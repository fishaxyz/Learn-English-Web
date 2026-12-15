import { schema, type Database } from "@english/database";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { audit } from "../audit";
import { fromReference, queueTranslations, queueVoicing } from "./service";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
const { dictionaryEntries: entries, dictionaryReference: reference } = schema;
type Reference = typeof reference.$inferSelect;

/**
 * The word bank (ADR 0045): the most useful English words, in the Quick dictionary before any lesson uses them, so
 * learners find their meanings, word family and synonyms first. From the New General Service List 1.2 (2,809
 * everyday words, by frequency) and the New Academic Word List 1.2 (academic words, for IELTS), both by Browne,
 * Culligan and Phillips, CC BY-SA 4.0 (assets/word-bank/README.md).
 */
export type BankWord = { rank: number; list: "ngsl" | "nawl"; word: string; pos: string | null; definition: string };

/** NAWL ranks come after NGSL's, so every everyday word comes first. */
export const NAWL_OFFSET = 3000;
const DIR = process.env["WORD_BANK_DIR"] ?? resolve(process.cwd(), "assets/word-bank");
const EVERYDAY = ["noun", "verb", "adj", "adv"] as const;
const FUNCTION = ["det", "pron", "prep", "conj", "num", "intj", "particle"];
const NAWL_POS: Record<string, string> = {
  n: "noun",
  "n pl.": "noun",
  verb: "verb",
  adj: "adj",
  adv: "adv",
  prep: "prep",
  det: "det",
  pron: "pron",
};

/** A CSV line's fields (quoted fields may hold commas and doubled quotes). */
export function csvFields(line: string): string[] {
  const out: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      out.push(field);
      field = "";
    } else field += c;
  }
  out.push(field);
  return out;
}

const rows = (text: string) =>
  text
    .split(/\r?\n/)
    .slice(1)
    .filter((l) => l.trim())
    .map(csvFields);

/** Both lists, everyday words first. NAWL's prefixes ("bio-") aren't words: they're left out. */
export function readWordBank(dir = DIR): BankWord[] {
  const ngsl = rows(readFileSync(resolve(dir, "ngsl-1.2.csv"), "utf8")).map(([rank, word, definition]) => ({
    rank: Number(rank),
    list: "ngsl" as const,
    word: (word ?? "").trim().toLowerCase(),
    pos: null,
    definition: (definition ?? "").trim(),
  }));
  const nawl = rows(readFileSync(resolve(dir, "nawl-1.2.csv"), "utf8")).flatMap(([rank, word, pos, definition]) => {
    const mapped = pos ? NAWL_POS[pos.trim()] : undefined;
    if (pos && !mapped && pos.trim() !== "") return [];
    return [
      {
        rank: NAWL_OFFSET + Number(rank),
        list: "nawl" as const,
        word: (word ?? "").trim().toLowerCase(),
        pos: mapped ?? null,
        definition: (definition ?? "").trim(),
      },
    ];
  });
  return [...ngsl, ...nawl].filter((w) => w.word && Number.isFinite(w.rank));
}

const NOUN_START =
  /^(a|an|the|someone|something|somebody|person|people|place|way|thing|things|act|amount|number|group|part|piece|kind|type|state|quality|feeling|time|money|system|area|one|any|food|animal|period|condition|situation|event|process)\b/i;
const ADJ_START =
  /^(having|being|able|full|not|very|relating|related|showing|causing|describes|describing|used to describe|of or|of good|of high|of low|in a|more|most|less|extremely|easy|difficult|good|bad|happy|without|likely|connected)\b/i;
const FUNCTION_START = /^used (to|when|for|before|after|in|with|as|between|instead)\b/i;

/**
 * The part of speech a list word is taught as. NAWL says; for NGSL it's read from the definition ("to …" is a
 * verb), then from what Wiktionary has for the word. `available`: the parts of speech the reference data has.
 */
export function guessPos(word: BankWord, available: string[]): string | null {
  if (!available.length) return null;
  const has = (p: string) => available.includes(p);
  if (word.pos) return has(word.pos) ? word.pos : (EVERYDAY.find(has) ?? available[0] ?? null);
  const d = word.definition;
  const fn = FUNCTION.filter(has);
  if (fn.length && (FUNCTION_START.test(d) || !EVERYDAY.some(has))) return fn[0] ?? null;
  if (/^to\s/i.test(d) && has("verb")) return "verb";
  const everyday = EVERYDAY.filter(has);
  if (everyday.length === 1) return everyday[0] ?? null;
  if (word.word.endsWith("ly") && has("adv")) return "adv";
  if (NOUN_START.test(d) && has("noun")) return "noun";
  if (ADJ_START.test(d) && has("adj")) return "adj";
  if (/ly$/.test(word.word) && has("adj")) return "adj";
  for (const p of ["noun", "adj", "adv", "verb"]) if (has(p)) return p;
  return available[0] ?? null;
}

/**
 * Adds the word bank to a site's Quick dictionary: a new entry for each list word (from the reference data, so with
 * its IPA and Wiktionary's translations), or the list's place and definition on the entry it already has. Missing
 * Vietnamese is then drafted and the new words are voiced, as for a lesson's words. Words Wiktionary doesn't have
 * are skipped.
 */
export async function addWordBank(db: Database, actorUserId: string | null, siteId: string, bank = readWordBank()) {
  return db.transaction(async (tx) => {
    const refs = await tx
      .select()
      .from(reference)
      .where(inArray(reference.word, [...new Set(bank.map((w) => w.word))]));
    const byWord = new Map<string, Reference[]>();
    for (const r of refs) byWord.set(r.word, [...(byWord.get(r.word) ?? []), r]);
    let added = 0;
    let updated = 0;
    const skipped: string[] = [];
    const seen = new Set<string>();
    for (const w of bank) {
      const found = byWord.get(w.word) ?? [];
      const pos = guessPos(
        w,
        found.map((r) => r.pos)
      );
      const ref = found.find((r) => r.pos === pos);
      if (!ref || seen.has(`${ref.word}|${ref.pos}`)) {
        if (!ref) skipped.push(w.word);
        continue;
      }
      seen.add(`${ref.word}|${ref.pos}`);
      const bankFields = { commonRank: w.rank, commonList: w.list, commonDefinition: w.definition || null };
      const made = await tx
        .insert(entries)
        .values({ siteId, ...fromReference(ref), ...bankFields })
        .onConflictDoNothing()
        .returning({ id: entries.id });
      if (made.length) added++;
      else {
        await tx
          .update(entries)
          .set(bankFields)
          .where(and(eq(entries.siteId, siteId), eq(entries.word, ref.word), eq(entries.pos, ref.pos)));
        updated++;
      }
    }
    await queueTranslations(tx, siteId);
    await queueVoicing(tx, siteId);
    await audit(tx, {
      siteId,
      actorUserId,
      action: "dictionary.word_bank_added",
      entityType: "site",
      entityId: siteId,
      data: { added, updated, skipped: skipped.length },
    });
    return { added, updated, skipped };
  });
}

/** How many of the site's words are from the word bank. */
export async function wordBankSize(db: Tx | Database, siteId: string) {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(entries)
    .where(and(eq(entries.siteId, siteId), isNotNull(entries.commonRank)));
  return row?.n ?? 0;
}
