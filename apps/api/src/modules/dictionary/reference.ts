import { schema, type Database } from "@english/database";
import { sql } from "drizzle-orm";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";

/**
 * The Quick dictionary's reference data (ADR 0014), from Wiktionary's English extract (kaikki.org, one JSON entry
 * per line, CC BY-SA 4.0). For each common word and part of speech it keeps what a card shows: UK and US IPA, the
 * most common meaning (short), and its Vietnamese, French and German translations. Inflected forms ("disrupted")
 * aren't kept: the worker finds a word's base form in its sentence. IPA gaps are filled from ipa-dict (MIT).
 */
export const LANGUAGES = ["vi", "fr", "de"] as const;
export const KAIKKI_URL = "https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl.gz";
export const IPA_DICT_URLS = {
  uk: "https://raw.githubusercontent.com/open-dict-data/ipa-dict/master/data/en_UK.txt",
  us: "https://raw.githubusercontent.com/open-dict-data/ipa-dict/master/data/en_US.txt",
};

type Sound = { ipa?: string; tags?: string[] };
/** A synonym, a derived or a related word, as Wiktionary lists them. */
type Linked = { word?: string; tags?: string[]; sense?: string };
type Sense = {
  glosses?: string[];
  tags?: string[];
  form_of?: unknown[];
  alt_of?: unknown[];
  translations?: Translation[];
  synonyms?: Linked[];
};
type Translation = { lang_code?: string; code?: string; word?: string; sense?: string };
export type WiktionaryEntry = {
  word?: string;
  pos?: string;
  lang_code?: string;
  sounds?: Sound[];
  senses?: Sense[];
  translations?: Translation[];
  synonyms?: Linked[];
  derived?: Linked[];
  related?: Linked[];
};
export type ReferenceRow = typeof schema.dictionaryReference.$inferInsert;

/** Wiktionary's parts of speech, as the cards name them (others, like names and phrases, are left out). */
const POS: Record<string, string> = {
  noun: "noun",
  verb: "verb",
  adj: "adj",
  adv: "adv",
  prep: "prep",
  conj: "conj",
  pron: "pron",
  det: "det",
  article: "det",
  intj: "intj",
  num: "num",
  particle: "particle",
  phrase: "phrase",
  prep_phrase: "phrase",
};
/** Meanings a learner shouldn't see first. */
const SKIP_SENSE = new Set([
  "form-of",
  "alt-of",
  "obsolete",
  "archaic",
  "dialectal",
  "rare",
  "nonstandard",
  "misspelling",
  "slang",
  "vulgar",
  "derogatory",
  "offensive",
]);
const UK_TAGS = ["Received-Pronunciation", "UK", "British"];
const US_TAGS = ["General-American", "US"];
/** Regional or old pronunciations, never the card's UK or US one. */
const REGIONAL = ["dialectal", "Northern-England", "Scotland", "Ireland", "Wales", "obsolete", "archaic"];
/** Lowercase words, hyphens and apostrophes ("well-being", "o'clock"): names and acronyms are left out. */
const WORD = /^[a-z][a-z'-]{0,39}$/;
/**
 * Phrases of two to four such words ("rely on", "take away", "in terms of"), which a lesson's words may make together
 * (ADR 0018). Not nouns ("climate change"): hovering "change" keeps its own card.
 */
const PHRASE = /^[a-z][a-z'-]*( [a-z][a-z'-]*){1,3}$/;
const PHRASE_POS = new Set(["verb", "phrase", "prep", "conj", "adv", "adj"]);
/**
 * Phrases that match ordinary text more often than they mean themselves: ending in an article or a pronoun ("on the",
 * "make it" in "make it easier", "in one") or starting with a joining word ("of the world", "and that").
 */
const LOOSE_END = new Set([
  "the",
  "a",
  "an",
  "it",
  "that",
  "this",
  "these",
  "those",
  "one",
  "them",
  "him",
  "her",
  "me",
  "us",
  "you",
  "there",
]);
const LOOSE_START = new Set(["of", "and", "or", "but"]);
const isPhrase = (word: string, pos: string) => {
  if (word.length > 60 || !PHRASE.test(word) || !PHRASE_POS.has(pos)) return false;
  const words = word.split(" ");
  return !LOOSE_START.has(words[0] ?? "") && !LOOSE_END.has(words.at(-1) ?? "");
};
const isWord = (word: string, pos: string) => WORD.test(word) || isPhrase(word, pos);
/** Wiktionary's mark for a phrase that just means its words ("may be: see may, be"). */
const LITERAL = /^Used other than figuratively or idiomatically/i;

/** A phrase's IPA from its words' ("rely on" → /rɪˈlaɪ ɒn/), when ipa-dict has every one of them. */
export function phraseIpa(phrase: string, ipa: Map<string, string>) {
  const words = phrase.split(" ").map((w) => ipa.get(w)?.replace(/^\/|\/$/g, ""));
  return words.every(Boolean) ? `/${words.join(" ")}/` : null;
}

/** A meaning short enough for a card: its first clause when it's long. */
function short(gloss: string) {
  const t = gloss.replace(/\s+/g, " ").trim();
  if (t.length <= 140) return t;
  const cut = t.slice(0, 140).replace(/[;,:]?\s+\S*$/, "");
  const clause = /^(.{40,}?)[;:]/.exec(t)?.[1];
  return clause && clause.length <= 140 ? clause : `${cut}…`;
}

function ipaOf(sounds: Sound[], wanted: string[]) {
  const tagged = sounds.find(
    (s) => s.ipa && s.tags?.some((t) => wanted.includes(t)) && !s.tags.some((t) => REGIONAL.includes(t))
  );
  return tagged?.ipa ?? sounds.find((s) => s.ipa && !s.tags?.length)?.ipa ?? null;
}

/**
 * For each language, the translations of the first meaning that has any: the card's own meaning first, then the
 * others in Wiktionary's order, then the entry's own list (grouped by the meaning each names).
 */
function translationsOf(meanings: Translation[][], list: Translation[]) {
  const groups = [...meanings];
  const bySense = new Map<string, Translation[]>();
  for (const t of list) {
    const key = t.sense ?? "";
    let group = bySense.get(key);
    if (!group) {
      group = [];
      bySense.set(key, group);
      groups.push(group);
    }
    group.push(t);
  }
  const out: Record<string, string[]> = {};
  for (const lang of LANGUAGES) {
    for (const group of groups) {
      const words = [
        ...new Set(group.filter((t) => (t.lang_code ?? t.code) === lang).map((t) => (t.word ?? "").trim())),
      ].filter(Boolean);
      if (words.length) {
        out[lang] = words.slice(0, 3);
        break;
      }
    }
  }
  return out;
}

const meaningWords = (s: string) => new Set(s.toLowerCase().match(/[a-z]{3,}/g) ?? []);

/**
 * A phrase's main meaning. Wiktionary often lists the literal one first ("carry out: to hold while moving it out");
 * the most translated one is the one learners look up ("to fulfill", ADR 0018). Translations sit with their meaning
 * (the full dump) or in the entry's list, labelled with it: then it's the meaning whose words the label shares most.
 * Without translations, the first idiomatic meaning.
 */
export function mainMeaning(senses: Sense[], translations: Translation[]) {
  const most = senses.reduce<Sense | undefined>(
    (best, s) => ((s.translations?.length ?? 0) > (best?.translations?.length ?? 0) ? s : best),
    undefined
  );
  if (most) return { sense: most, label: undefined };
  const counts = new Map<string, number>();
  for (const t of translations) if (t.sense) counts.set(t.sense, (counts.get(t.sense) ?? 0) + 1);
  const label = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (label) {
    const wanted = meaningWords(label);
    let best: { sense: Sense; shared: number } | null = null;
    for (const sense of senses) {
      const shared = [...meaningWords(sense.glosses?.[0] ?? "")].filter((w) => wanted.has(w)).length;
      if (shared > (best?.shared ?? 0)) best = { sense, shared };
    }
    if (best) return { sense: best.sense, label };
  }
  return { sense: senses.find((s) => s.tags?.includes("idiomatic")), label };
}

/** One reference row from a Wiktionary entry, or null for what the dictionary leaves out. */
export function referenceRow(entry: WiktionaryEntry): ReferenceRow | null {
  const word = entry.word ?? "";
  const pos = POS[entry.pos ?? ""];
  if (!pos || !isWord(word, pos) || (entry.lang_code && entry.lang_code !== "en")) return null;
  const usable = (entry.senses ?? []).filter(
    (s) =>
      s.glosses?.length &&
      !s.form_of &&
      !s.alt_of &&
      !s.tags?.some((t) => SKIP_SENSE.has(t)) &&
      !LITERAL.test(s.glosses[0] ?? "")
  );
  const main = word.includes(" ") ? mainMeaning(usable, entry.translations ?? []) : null;
  const senses = main?.sense ? [main.sense, ...usable.filter((s) => s !== main.sense)] : usable;
  const list = entry.translations ?? [];
  const gloss = senses[0]?.glosses?.[0];
  const sounds = entry.sounds ?? [];
  const row: ReferenceRow = {
    word,
    pos,
    ipaUk: ipaOf(sounds, UK_TAGS),
    ipaUs: ipaOf(sounds, US_TAGS),
    definition: gloss ? short(gloss) : null,
    // The card's meaning first, then the other usable ones, then the rest.
    translations: translationsOf(
      [...senses, ...(entry.senses ?? []).filter((x) => !senses.includes(x))].map((x) => x.translations ?? []),
      main?.label === undefined ? list : [...list.filter((t) => t.sense === main.label), ...list]
    ),
    ...(word.includes(" ") ? {} : detailsOf(entry, senses)),
  };
  // A form-only entry ("disrupted: simple past of disrupt") has nothing of its own to show.
  return row.definition ? row : null;
}

/** Synonyms a learner may use: everyday words or short phrases, not old, rare or rude ones (ADR 0044). */
const SYNONYM = /^[a-z][a-z'-]*( [a-z][a-z'-]*){0,2}$/;
const usableLink = (l: Linked, word: string, pattern: RegExp) =>
  !!l.word && l.word !== word && pattern.test(l.word) && !l.tags?.some((t) => SKIP_SENSE.has(t));

/**
 * The candidates for a word's details (ADR 0044): up to 4 everyday meanings, the synonyms of the first three
 * (theirs first, then the entry's own list), and its family (related and derived single words). The local AI picks
 * from them later; nothing here is shown as it is.
 */
export function detailsOf(entry: WiktionaryEntry, senses: Sense[]) {
  const word = entry.word ?? "";
  const linked = (list: Linked[] | undefined, pattern: RegExp) =>
    (list ?? []).filter((l) => usableLink(l, word, pattern)).map((l) => l.word ?? "");
  const unique = (list: string[], max: number) => [...new Set(list)].slice(0, max);
  return {
    senses: unique(senses.map((s) => short(s.glosses?.[0] ?? "")).filter(Boolean), 4),
    synonyms: unique(
      [...senses.slice(0, 3).flatMap((s) => linked(s.synonyms, SYNONYM)), ...linked(entry.synonyms, SYNONYM)],
      15
    ),
    family: unique([...linked(entry.related, WORD), ...linked(entry.derived, WORD)], 30),
  };
}

/** ipa-dict's lines ("word\t/ipa/, /other/") as word → first IPA. */
export function ipaDict(text: string) {
  const map = new Map<string, string>();
  for (const line of text.split("\n")) {
    const [word, ipa] = line.split("\t");
    const first = ipa?.split(",")[0]?.trim();
    if (word && first && !map.has(word)) map.set(word, first);
  }
  return map;
}

/**
 * Replaces the reference data with the entries read from `lines` (Wiktionary's JSON lines), filling IPA gaps from
 * ipa-dict. The first entry for a word and part of speech wins (Wiktionary lists the most common one first).
 */
export async function importReference(
  db: Database,
  lines: Readable,
  ipa: { uk: Map<string, string>; us: Map<string, string> },
  progress: (n: number) => void = () => {}
) {
  const { dictionaryReference: table } = schema;
  let read = 0;
  let kept = 0;
  await db.transaction(async (tx) => {
    await tx.delete(table);
    let batch: ReferenceRow[] = [];
    const flush = async () => {
      if (!batch.length) return;
      await tx.insert(table).values(batch).onConflictDoNothing();
      batch = [];
    };
    for await (const line of createInterface({ input: lines, crlfDelay: Infinity })) {
      if (!line.trim()) continue;
      read++;
      if (read % 100_000 === 0) progress(read);
      let entry: WiktionaryEntry;
      try {
        entry = JSON.parse(line) as WiktionaryEntry;
      } catch {
        continue;
      }
      const row = referenceRow(entry);
      if (!row) continue;
      row.ipaUk ??= ipa.uk.get(row.word) ?? phraseIpa(row.word, ipa.uk);
      row.ipaUs ??= ipa.us.get(row.word) ?? phraseIpa(row.word, ipa.us);
      batch.push(row);
      kept++;
      if (batch.length >= 2000) await flush();
    }
    await flush();
  });
  const [count] = await db.select({ n: sql<number>`count(*)::int` }).from(table);
  return { read, kept, rows: count?.n ?? 0 };
}
