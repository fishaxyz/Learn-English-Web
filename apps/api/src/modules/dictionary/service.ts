import { schema, type Database } from "@english/database";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { invalid, notFound } from "../../errors";
import { audit } from "../audit";
import { enqueue, markSucceeded, type JobRow } from "../jobs/service";
import { isLooking } from "../lexicon/suggestions";
import { detailsProgress, queueDetails } from "./details";
import { wordBankSize } from "./word-bank";
import { approvedLexicalItems } from "../lexical-items/service";
import { blockTexts, type RichTextDocument } from "../rich-text";
import type { VoiceCatalog } from "../tts/voices";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Tx | Database;
const { dictionaryEntries: entries, dictionaryReference: reference, dictionarySettings: settings } = schema;
const { revisionWords: words, mediaAssets: assets, dictionaryPhrases: phrases } = schema;
type Entry = typeof entries.$inferSelect;

/**
 * The Quick dictionary (ADR 0014): one dictionary for the whole site, grown lesson by lesson.
 *
 * When a lesson is published, the worker finds its words (base form, part of speech in the sentence, and how the
 * written form relates to it); each new base word becomes an entry, made from the reference data (Wiktionary).
 * Missing Vietnamese is drafted by the local AI (shown as a machine translation). Each entry is voiced once in a UK
 * and a US voice (ElevenLabs); a word already in the dictionary is reused, never voiced again. Voicing stops at
 * 95% of the month's characters (a warning shows from 80%).
 */
export const WORDS_JOB = "dictionary.words";
export const TRANSLATE_WORDS_JOB = "dictionary.translate";
export const VOICE_WORDS_JOB = "dictionary.voice";
export const VOICE_MODEL = "eleven_multilingual_v2";
export const USAGE_WARN = 0.8;
export const USAGE_STOP = 0.95;
const TRANSLATE_BATCH = 40;
const VOICE_BATCH = 25; // entries, so up to 50 files
const RECHECK_HOURS = 24;
const POS = ["noun", "verb", "adj", "adv"] as const;
const POS_ORDER: readonly string[] = [...POS, "prep", "conj", "pron", "det", "intj", "num", "particle", "phrase"];
/** Which entry a phrase run as written ("in terms of") takes when the dictionary has it under several. */
const PHRASE_ORDER: readonly string[] = ["verb", "phrase", "prep", "conj", "adv", "adj"];

/**
 * A lesson's words job key. "2": with phrases (ADR 0018); lessons done before them are found again by "add words from
 * published lessons" (only new entries are voiced).
 */
const WORDS_KEY = "dictionary-words:2:";
const wordsKey = (revisionId: string) => `${WORDS_KEY}${revisionId}`;
const translateKey = (siteId: string) => `dictionary-translate:${siteId}:`;
const voiceKey = (siteId: string) => `dictionary-voice:${siteId}:`;

/** Asks the worker for a published lesson's words (from publishing, or "add words from published lessons"). */
export async function queueLessonWords(
  tx: Tx,
  revision: { id: string; siteId: string; richText: unknown },
  actorUserId: string | null
) {
  const blocks = [...blockTexts(revision.richText as RichTextDocument)]
    .filter(([, text]) => /\p{L}/u.test(text))
    .map(([blockId, text]) => ({ blockId, text }));
  if (!blocks.length) return null;
  return enqueue(tx, {
    siteId: revision.siteId,
    type: WORDS_JOB,
    idempotencyKey: wordsKey(revision.id),
    createdBy: actorUserId,
    maxAttempts: 3,
    payload: { revisionId: revision.id, blocks },
  });
}

/** Lowercase, tidy spaces: how a phrase is found again. */
export const phraseKey = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
const tidySpoken = (s: string) =>
  s
    .replace(/^[\s.…]+/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 600);
/** One word (it has a Quick dictionary entry), not a phrase. */
export const isSingleWord = (s: string) => /^[\p{L}'’-]+$/u.test(s);

/**
 * What a Lexical Vocabulary item's 🔊 says (ADR 0015): the item itself, or for a sentence structure ("Only recently
 * have + S + V3") its example from the text (or its first example; or its words before the pattern).
 */
export function spokenText(item: { kind: string; text: string; examples: { text: string; inText?: boolean }[] }) {
  if (item.kind === "STRUCTURE") {
    const example = item.examples.find((e) => e.inText) ?? item.examples[0];
    return tidySpoken(example ? example.text : (item.text.split(/\s\+\s/)[0] ?? ""));
  }
  return tidySpoken(item.text);
}

/**
 * A published lesson's Lexical Vocabulary items become spoken phrases of the site (new ones are voiced; known ones
 * are reused). Single words are left to the Quick dictionary, which the lesson's words job fills.
 */
export async function queueLessonPhrases(tx: Tx, revision: { id: string; siteId: string; richText: unknown }) {
  const items = await approvedLexicalItems(tx, revision);
  const texts = [
    ...new Map(
      items
        .map((i) => spokenText(i))
        .filter((t) => t && !isSingleWord(t))
        .map((t) => [phraseKey(t), t])
    ).entries(),
  ];
  if (texts.length) {
    await tx
      .insert(phrases)
      .values(texts.map(([key, text]) => ({ siteId: revision.siteId, key, text })))
      .onConflictDoNothing();
  }
  await queueVoicing(tx, revision.siteId);
  return texts.length;
}

const wordsResult = z.strictObject({
  words: z
    .array(
      z.strictObject({
        blockId: z.string().min(1).max(200),
        start: z.number().int().min(0),
        end: z.number().int().min(1),
        surface: z.string().min(1).max(100),
        lemma: z.string().min(1).max(100),
        pos: z.enum(POS),
        form: z.string().max(60).nullable(),
      })
    )
    .max(20_000),
  phrases: z
    .array(
      z.strictObject({
        blockId: z.string().min(1).max(200),
        parts: z
          .array(z.strictObject({ start: z.number().int().min(0), end: z.number().int().min(1) }))
          .min(1)
          .max(4),
        surface: z.string().min(1).max(200),
        lemma: z.string().min(1).max(100),
        pos: z.enum(["verb", "any"]),
        form: z.string().max(60).nullable(),
      })
    )
    .max(100_000)
    .default([]),
});
type Phrase = z.infer<typeof wordsResult>["phrases"][number];

const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) =>
  a.start < b.end && b.start < a.end;

/**
 * The phrases a lesson's words make (ADR 0018): the worker's candidates the dictionary has, the one with the most words
 * first wherever they overlap ("look forward to" over "look … to"); a phrase's words then share its card.
 */
async function lessonPhrases(tx: Tx, candidates: Phrase[]) {
  const lemmas = [...new Set(candidates.map((p) => p.lemma.toLowerCase()).filter((l) => l.includes(" ")))];
  const refs: Reference[] = [];
  for (let i = 0; i < lemmas.length; i += 2000) {
    refs.push(
      ...(await tx
        .select()
        .from(reference)
        .where(inArray(reference.word, lemmas.slice(i, i + 2000))))
    );
  }
  const byWord = new Map<string, Reference[]>();
  for (const r of refs.filter((r) => PHRASE_ORDER.includes(r.pos))) {
    byWord.set(r.word, [...(byWord.get(r.word) ?? []), r]);
  }
  const matched = candidates.flatMap((p) => {
    const options = (byWord.get(p.lemma.toLowerCase()) ?? []).sort(
      (a, b) => PHRASE_ORDER.indexOf(a.pos) - PHRASE_ORDER.indexOf(b.pos)
    );
    const ref = p.pos === "verb" ? options.find((r) => r.pos === "verb") : options[0];
    if (!ref || p.parts.some((x) => x.end <= x.start)) return [];
    const written = p.parts.length === 1 && p.surface.toLowerCase() === ref.word;
    return [{ ...p, ref, form: written ? null : p.form }];
  });
  const size = (p: (typeof matched)[number]) => p.ref.word.split(" ").length;
  const span = (p: Phrase) => p.parts.reduce((n, x) => n + x.end - x.start, 0);
  matched.sort((a, b) => size(b) - size(a) || span(b) - span(a) || a.parts.length - b.parts.length);
  const taken = new Map<string, { start: number; end: number }[]>();
  return matched.filter((p) => {
    const used = taken.get(p.blockId) ?? [];
    if (p.parts.some((x) => used.some((u) => overlaps(x, u)))) return false;
    taken.set(p.blockId, [...used, ...p.parts]);
    return true;
  });
}

type Reference = typeof reference.$inferSelect;
export const fromReference = (r: Reference): Omit<typeof entries.$inferInsert, "siteId"> => ({
  word: r.word,
  pos: r.pos,
  ipaUk: r.ipaUk,
  ipaUs: r.ipaUs,
  definition: r.definition,
  translations: Object.fromEntries(
    Object.entries(r.translations).map(([lang, list]) => [
      lang,
      { text: list.join(", "), source: "wiktionary" as const },
    ])
  ),
});

/**
 * The worker's words: each is matched to the reference data by its base form and part of speech (or another part of
 * speech of the same word, or the word as written when the base form isn't a word: "specie", "instal"). New base
 * words become entries; the lesson's word map is saved; then translating and voicing go on in the background. Phrases
 * the dictionary has ("relied on", "took … away") take the place of their words (ADR 0018).
 */
export async function completeWordsJob(tx: Tx, job: JobRow, raw: unknown) {
  const parsed = wordsResult.safeParse(raw);
  if (!parsed.success) throw invalid("The job's result isn't valid");
  const { revisionId } = job.payloadJson as { revisionId: string };
  const [revision] = await tx
    .select({ id: schema.resourceRevisions.id, status: schema.resourceRevisions.status })
    .from(schema.resourceRevisions)
    .where(eq(schema.resourceRevisions.id, revisionId));
  if (!revision || revision.status !== "PUBLISHED") {
    await markSucceeded(tx, job, { stale: true });
    return true;
  }
  const phrasesFound = await lessonPhrases(tx, parsed.data.phrases);
  const inPhrase = (w: { blockId: string; start: number; end: number }) =>
    phrasesFound.some((p) => p.blockId === w.blockId && p.parts.some((x) => overlaps(x, w)));
  const found = parsed.data.words.filter((w) => w.end > w.start && !inPhrase(w));
  const candidates = [...new Set(found.flatMap((w) => [w.lemma.toLowerCase(), w.surface.toLowerCase()]))];
  const refs = candidates.length ? await tx.select().from(reference).where(inArray(reference.word, candidates)) : [];
  const exact = new Map(refs.map((r) => [`${r.word}|${r.pos}`, r]));
  const anyPos = new Map<string, Reference>();
  for (const r of [...refs].sort((a, b) => POS_ORDER.indexOf(a.pos) - POS_ORDER.indexOf(b.pos))) {
    if (!anyPos.has(r.word)) anyPos.set(r.word, r);
  }
  const lookup = (word: string, pos: string) => exact.get(`${word}|${pos}`) ?? anyPos.get(word);
  const matched = found.flatMap((w) => {
    const lemma = w.lemma.toLowerCase();
    const surface = w.surface.toLowerCase();
    const byLemma = lookup(lemma, w.pos);
    if (byLemma) return [{ ...w, ref: byLemma, form: surface === byLemma.word ? null : w.form }];
    const bySurface = lookup(surface, w.pos);
    return bySurface ? [{ ...w, ref: bySurface, form: null }] : [];
  });

  const siteId = job.siteId;
  const wanted = [...new Map([...matched, ...phrasesFound].map((m) => [`${m.ref.word}|${m.ref.pos}`, m.ref])).values()];
  let added = 0;
  for (let i = 0; i < wanted.length; i += 500) {
    const made = await tx
      .insert(entries)
      .values(wanted.slice(i, i + 500).map((r) => ({ siteId, ...fromReference(r) })))
      .onConflictDoNothing()
      .returning({ id: entries.id });
    added += made.length;
  }
  const ids = new Map(
    (
      await tx
        .select({ id: entries.id, word: entries.word, pos: entries.pos })
        .from(entries)
        .where(
          and(
            eq(entries.siteId, siteId),
            inArray(
              entries.word,
              wanted.map((r) => r.word)
            )
          )
        )
    ).map((e) => [`${e.word}|${e.pos}`, e.id])
  );
  await tx.delete(words).where(eq(words.revisionId, revisionId));
  const rows: (typeof words.$inferInsert)[] = matched.flatMap((m) => {
    const entryId = ids.get(`${m.ref.word}|${m.ref.pos}`);
    return entryId
      ? [{ revisionId, siteId, blockId: m.blockId, start: m.start, end: m.end, entryId, form: m.form }]
      : [];
  });
  for (const p of phrasesFound) {
    const entryId = ids.get(`${p.ref.word}|${p.ref.pos}`);
    const phraseStart = p.parts[0]?.start;
    if (!entryId || phraseStart === undefined) continue;
    for (const x of p.parts) {
      rows.push({
        revisionId,
        siteId,
        blockId: p.blockId,
        start: x.start,
        end: x.end,
        entryId,
        form: p.form,
        phraseStart,
      });
    }
  }
  for (let i = 0; i < rows.length; i += 1000) {
    await tx
      .insert(words)
      .values(rows.slice(i, i + 1000))
      .onConflictDoNothing();
  }
  await queueTranslations(tx, siteId);
  await queueVoicing(tx, siteId);
  // New words get their meanings, word family and synonyms (ADR 0044).
  await queueDetails(tx, siteId);
  await markSucceeded(tx, job, { words: rows.length, added });
  return true;
}

/** Entries without Vietnamese, for the local AI to draft (one batch at a time; the next follows when it's done). */
export async function queueTranslations(tx: Tx, siteId: string) {
  if (await isLooking(tx, siteId, translateKey(siteId))) return null;
  const missing = await tx
    .select({ id: entries.id, word: entries.word, pos: entries.pos, definition: entries.definition })
    .from(entries)
    .where(
      and(
        eq(entries.siteId, siteId),
        or(sql`not jsonb_exists(${entries.translations}, 'vi')`, sql`${entries.translations}->'vi'->>'source' = 'fake'`)
      )
    )
    // Missing ones first: the test stack's stand-ins are only replaced by the real AI.
    .orderBy(sql`jsonb_exists(${entries.translations}, 'vi')`, asc(entries.createdAt), asc(entries.word))
    .limit(TRANSLATE_BATCH);
  if (!missing.length) return null;
  return enqueue(tx, {
    siteId,
    type: TRANSLATE_WORDS_JOB,
    idempotencyKey: `${translateKey(siteId)}${Date.now()}`,
    createdBy: null,
    maxAttempts: 2,
    payload: {
      language: "vi",
      items: missing.map((m) => ({ entryId: m.id, word: m.word, pos: m.pos, definition: m.definition })),
    },
  });
}

const translateResult = z.strictObject({
  ai: z.boolean(),
  /** The test stack's stand-ins ("[VI] word"): they never replace anything, and the real AI replaces them. */
  fake: z.boolean().optional(),
  items: z.array(z.strictObject({ entryId: z.string(), text: z.string() })).max(500),
});

/** The local AI's Vietnamese drafts: saved where there's still none (an editor's or Wiktionary's always wins). */
export async function completeTranslateWordsJob(tx: Tx, job: JobRow, raw: unknown) {
  const parsed = translateResult.safeParse(raw);
  if (!parsed.success) throw invalid("The job's result isn't valid");
  const asked = new Set((job.payloadJson as { items: { entryId: string }[] }).items.map((i) => i.entryId));
  let saved = 0;
  for (const item of parsed.data.items) {
    const text = item.text.replace(/\s+/g, " ").trim().slice(0, 200);
    if (!asked.has(item.entryId) || !text) continue;
    const source = parsed.data.fake ? "fake" : "ai";
    const done = await tx
      .update(entries)
      .set({ translations: sql`${entries.translations} || ${JSON.stringify({ vi: { text, source } })}::jsonb` })
      .where(
        and(
          eq(entries.id, item.entryId),
          eq(entries.siteId, job.siteId),
          parsed.data.fake
            ? sql`not jsonb_exists(${entries.translations}, 'vi')`
            : or(
                sql`not jsonb_exists(${entries.translations}, 'vi')`,
                sql`${entries.translations}->'vi'->>'source' = 'fake'`
              )
        )
      )
      .returning({ id: entries.id });
    saved += done.length;
  }
  await markSucceeded(tx, job, { saved, ai: parsed.data.ai });
  // The next batch, while the model answers (a word it can't translate stops the chain once it's alone).
  if (parsed.data.ai && saved > 0) await queueTranslations(tx, job.siteId);
  return true;
}

/** The site's settings row (made with no voices). */
export async function settingsFor(db: Db, siteId: string) {
  const [row] = await db.select().from(settings).where(eq(settings.siteId, siteId));
  if (row) return row;
  const [made] = await db.insert(settings).values({ siteId }).onConflictDoNothing().returning();
  if (made) return made;
  const [again] = await db.select().from(settings).where(eq(settings.siteId, siteId));
  if (!again) throw notFound("Dictionary settings");
  return again;
}

/**
 * Makes sure the site has a UK and a US voice for words the provider knows (the first of each in the catalog when
 * not), and remembers which provider the API runs with. The test stack (fake voices) never replaces voices chosen
 * for the real provider; the real provider replaces voices it doesn't know (left by the test stack).
 */
export async function ensureVoices(db: Database, siteId: string, catalog: VoiceCatalog) {
  const current = await settingsFor(db, siteId);
  const fake = catalog.provider === "fake";
  const voices = await catalog.voices().catch(() => []);
  const pick = (id: string | null, accent: "uk" | "us") => {
    const known = voices.some((v) => v.id === id && v.accent === accent);
    if (id && (known || fake || !voices.length)) return id;
    return voices.find((v) => v.accent === accent)?.id ?? id;
  };
  const [row] = await db
    .update(settings)
    .set({ voiceUk: pick(current.voiceUk, "uk"), voiceUs: pick(current.voiceUs, "us"), provider: catalog.provider })
    .where(eq(settings.siteId, siteId))
    .returning();
  return row ?? current;
}

/** Whether voicing waits: paused at the credit limit, until resumed or a day has passed (to check again). */
const waiting = (s: typeof settings.$inferSelect) =>
  s.paused && s.usageCheckedAt !== null && Date.now() - s.usageCheckedAt.getTime() < RECHECK_HOURS * 3_600_000;

/** Entries still without a UK or US voice, for the worker (one batch at a time; the next follows). */
export async function queueVoicing(tx: Tx, siteId: string) {
  const s = await settingsFor(tx, siteId);
  if (!s.voiceUk || !s.voiceUs || waiting(s)) return null;
  if (await isLooking(tx, siteId, voiceKey(siteId))) return null;
  // The real provider voices again what the test stack voiced (silence); the test stack never touches real audio.
  const real = s.provider !== null && s.provider !== "fake";
  const todo = await tx
    .select({
      id: entries.id,
      word: entries.word,
      uk: entries.audioUkAssetId,
      us: entries.audioUsAssetId,
      provider: entries.audioProvider,
    })
    .from(entries)
    .where(
      and(
        eq(entries.siteId, siteId),
        isNull(entries.audioError),
        or(
          isNull(entries.audioUkAssetId),
          isNull(entries.audioUsAssetId),
          real ? eq(entries.audioProvider, "fake") : undefined
        )
      )
    )
    .orderBy(asc(entries.createdAt), asc(entries.word))
    .limit(VOICE_BATCH);
  // Then Lexical Vocabulary phrases (ADR 0015), in the same batches.
  const phraseTodo =
    todo.length < VOICE_BATCH
      ? await tx
          .select({
            id: phrases.id,
            word: phrases.text,
            uk: phrases.audioUkAssetId,
            us: phrases.audioUsAssetId,
            provider: phrases.audioProvider,
          })
          .from(phrases)
          .where(
            and(
              eq(phrases.siteId, siteId),
              isNull(phrases.audioError),
              or(
                isNull(phrases.audioUkAssetId),
                isNull(phrases.audioUsAssetId),
                real ? eq(phrases.audioProvider, "fake") : undefined
              )
            )
          )
          .orderBy(asc(phrases.createdAt), asc(phrases.key))
          .limit(VOICE_BATCH - todo.length)
      : [];
  if (!todo.length && !phraseTodo.length) return null;
  const itemsOf = (list: typeof todo, target: "entry" | "phrase") =>
    list.flatMap((e) => {
      const again = real && e.provider === "fake";
      return [
        ...(e.uk && !again ? [] : [{ entryId: e.id, word: e.word, accent: "uk", voiceId: s.voiceUk, target }]),
        ...(e.us && !again ? [] : [{ entryId: e.id, word: e.word, accent: "us", voiceId: s.voiceUs, target }]),
      ];
    });
  const items = [...itemsOf(todo, "entry"), ...itemsOf(phraseTodo, "phrase")];
  return enqueue(tx, {
    siteId,
    type: VOICE_WORDS_JOB,
    idempotencyKey: `${voiceKey(siteId)}${Date.now()}`,
    createdBy: null,
    maxAttempts: 3,
    payload: { modelId: VOICE_MODEL, stopAt: USAGE_STOP, items },
  });
}

const voiceResult = z.strictObject({
  /** The speech provider that made the files ("elevenlabs", or "fake" on the test stack). */
  provider: z.string().min(1).max(40),
  usage: z.strictObject({ used: z.number().int().min(0), limit: z.number().int().min(0) }).nullable(),
  paused: z.boolean(),
  files: z
    .array(
      z.strictObject({
        entryId: z.string(),
        accent: z.enum(["uk", "us"]),
        objectKey: z.string().max(300),
        mimeType: z.enum(["audio/mpeg", "audio/wav"]),
        bytes: z.number().int().min(1).max(5_000_000),
        checksumSha256: z.string().regex(/^[0-9a-f]{64}$/),
        durationMs: z.number().int().min(1).max(60_000),
      })
    )
    .max(200),
  failed: z.array(z.strictObject({ entryId: z.string(), error: z.string().max(300) })).max(200),
});

/** The worker's word files (registered and set on their entries), and the credit check that came with them. */
export async function completeVoiceJob(tx: Tx, job: JobRow, raw: unknown) {
  const parsed = voiceResult.safeParse(raw);
  if (!parsed.success) throw invalid("The job's result isn't valid");
  const r = parsed.data;
  const payloadItems = (job.payloadJson as { items: { entryId: string; accent: string; target?: string }[] }).items;
  const asked = new Set(payloadItems.map((i) => `${i.entryId}|${i.accent}`));
  // Each file is a dictionary entry's or a spoken phrase's (ADR 0015).
  const isPhrase = new Set(payloadItems.filter((i) => i.target === "phrase").map((i) => i.entryId));
  for (const f of r.files) {
    if (!asked.has(`${f.entryId}|${f.accent}`) || !f.objectKey.startsWith(`${job.siteId}/words/`)) {
      throw invalid("A file isn't this job's");
    }
    const [asset] = await tx
      .insert(assets)
      .values({
        siteId: job.siteId,
        objectKey: f.objectKey,
        mimeType: f.mimeType,
        checksumSha256: f.checksumSha256,
        bytes: f.bytes,
        durationMs: f.durationMs,
        status: "READY",
        source: "tts",
      })
      .returning({ id: assets.id });
    if (!asset) throw invalid("The file couldn't be registered");
    const audio = {
      ...(f.accent === "uk" ? { audioUkAssetId: asset.id } : { audioUsAssetId: asset.id }),
      audioProvider: r.provider,
    };
    if (isPhrase.has(f.entryId)) {
      await tx
        .update(phrases)
        .set(audio)
        .where(and(eq(phrases.id, f.entryId), eq(phrases.siteId, job.siteId)));
    } else {
      await tx
        .update(entries)
        .set(audio)
        .where(and(eq(entries.id, f.entryId), eq(entries.siteId, job.siteId)));
    }
  }
  for (const f of r.failed) {
    if (![...asked].some((a) => a.startsWith(`${f.entryId}|`))) continue;
    if (isPhrase.has(f.entryId)) {
      await tx
        .update(phrases)
        .set({ audioError: f.error })
        .where(and(eq(phrases.id, f.entryId), eq(phrases.siteId, job.siteId)));
    } else {
      await tx
        .update(entries)
        .set({ audioError: f.error })
        .where(and(eq(entries.id, f.entryId), eq(entries.siteId, job.siteId)));
    }
  }
  const atLimit = r.paused || (r.usage !== null && r.usage.limit > 0 && r.usage.used / r.usage.limit >= USAGE_STOP);
  await settingsFor(tx, job.siteId);
  await tx
    .update(settings)
    .set({
      paused: atLimit,
      ...(r.usage ? { charactersUsed: r.usage.used, charactersLimit: r.usage.limit } : {}),
      usageCheckedAt: new Date(),
    })
    .where(eq(settings.siteId, job.siteId));
  await markSucceeded(tx, job, { files: r.files.length, failed: r.failed.length, paused: atLimit });
  if (!atLimit && r.files.length) await queueVoicing(tx, job.siteId);
  return true;
}

// --- What learners see.

/** The lesson a published revision belongs to (to refresh its cached page). */
export async function lessonOfRevision(db: Db, revisionId: string) {
  const [row] = await db
    .select({ kind: schema.resources.kind, slug: schema.resourceLocalizations.slug })
    .from(schema.resourceLocalizations)
    .innerJoin(schema.resources, eq(schema.resources.id, schema.resourceLocalizations.resourceId))
    .where(eq(schema.resourceLocalizations.publishedRevisionId, revisionId))
    .limit(1);
  return row ?? null;
}

/**
 * A published lesson's words with cards: where each is, its entry, and how its form relates to it. A phrase's parts
 * share their `phraseStart`.
 */
export async function lessonWords(db: Db, revisionId: string) {
  return db
    .select({
      blockId: words.blockId,
      start: words.start,
      end: words.end,
      entryId: words.entryId,
      form: words.form,
      phraseStart: words.phraseStart,
    })
    .from(words)
    .where(eq(words.revisionId, revisionId))
    .orderBy(asc(words.blockId), asc(words.start));
}

/** One entry, for a card (any entry of the site: they're public once a lesson uses them). */
export async function entryById(db: Db, siteId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await db
    .select()
    .from(entries)
    .where(and(eq(entries.id, id), eq(entries.siteId, siteId)));
  return row ?? null;
}

/**
 * The sound of each Lexical Vocabulary item (ADR 0015): a single word's Quick dictionary entry, or the item's spoken
 * phrase. Asset ids and their files, by item; null when it isn't voiced (yet).
 */
export async function itemAudio(
  db: Db,
  siteId: string,
  items: { id: string; kind: string; text: string; examples: { text: string; inText?: boolean }[] }[]
) {
  const spoken = items.map((i) => ({ id: i.id, text: spokenText(i) }));
  const keys = [...new Set(spoken.map((s) => phraseKey(s.text)).filter(Boolean))];
  if (!keys.length) return new Map<string, { uk: AudioFile | null; us: AudioFile | null }>();
  const [phraseRows, entryRows] = await Promise.all([
    db
      .select({ key: phrases.key, uk: phrases.audioUkAssetId, us: phrases.audioUsAssetId })
      .from(phrases)
      .where(and(eq(phrases.siteId, siteId), inArray(phrases.key, keys))),
    db
      .select({ key: entries.word, uk: entries.audioUkAssetId, us: entries.audioUsAssetId })
      .from(entries)
      .where(and(eq(entries.siteId, siteId), inArray(entries.word, keys))),
  ]);
  const byKey = new Map<string, { uk: string | null; us: string | null }>();
  for (const r of [...entryRows, ...phraseRows]) {
    const was = byKey.get(r.key);
    if (!was || (!was.uk && r.uk)) byKey.set(r.key, { uk: r.uk, us: r.us });
  }
  const ids = [...byKey.values()].flatMap((a) => [a.uk, a.us]).filter((x): x is string => Boolean(x));
  const files = new Map(
    ids.length
      ? (await db.select({ id: assets.id, key: assets.objectKey }).from(assets).where(inArray(assets.id, ids))).map(
          (a) => [a.id, a.key]
        )
      : []
  );
  const file = (id: string | null): AudioFile | null => {
    const key = id ? files.get(id) : undefined;
    return id && key ? { id, key } : null;
  };
  return new Map(
    spoken.map((s) => {
      const a = byKey.get(phraseKey(s.text));
      return [s.id, { uk: file(a?.uk ?? null), us: file(a?.us ?? null) }];
    })
  );
}
export type AudioFile = { id: string; key: string };

/** The files of audio assets, by asset id (for their lasting links). */
export async function assetKeys(db: Db, ids: (string | null)[]) {
  const wanted = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  const rows = wanted.length
    ? await db.select({ id: assets.id, key: assets.objectKey }).from(assets).where(inArray(assets.id, wanted))
    : [];
  return new Map(rows.map((r) => [r.id, r.key]));
}

/** The asset file of an entry's audio, for its lasting link. */
export async function audioKeys(db: Db, entry: Entry) {
  const ids = [entry.audioUkAssetId, entry.audioUsAssetId].filter((x): x is string => Boolean(x));
  const rows = ids.length
    ? await db.select({ id: assets.id, key: assets.objectKey }).from(assets).where(inArray(assets.id, ids))
    : [];
  const key = (id: string | null) => rows.find((r) => r.id === id)?.key ?? null;
  return { uk: key(entry.audioUkAssetId), us: key(entry.audioUsAssetId) };
}

/** The file behind a word's lasting audio link: only while an entry uses it. */
export function wordAudioLookup(db: Database) {
  return async (assetId: string) => {
    const [row] = await db
      .select({ key: assets.objectKey })
      .from(assets)
      .where(
        and(
          eq(assets.id, assetId),
          // Also a speaking question's sample answers read aloud (ADR 0042), while it and its answers are approved.
          sql`(exists (select 1 from dictionary_entries e where e.audio_uk_asset_id = ${assets.id} or e.audio_us_asset_id = ${assets.id})
            or exists (select 1 from dictionary_phrases p where p.audio_uk_asset_id = ${assets.id} or p.audio_us_asset_id = ${assets.id})
            or exists (select 1 from speaking_questions q where q.status = 'APPROVED' and q.samples_status = 'APPROVED'
              and q.voice -> 'files' @> jsonb_build_array(jsonb_build_object('assetId', ${assets.id}::text))))`
        )
      )
      .limit(1);
    return row?.key ?? null;
  };
}

// --- The admin page.

/** The admin page's summary: size, what's waiting, the voices and the credit check. */
export async function overview(db: Database, siteId: string) {
  const s = await settingsFor(db, siteId);
  const [counts] = await db
    .select({
      entries: sql<number>`count(*)::int`,
      waitingVoices: sql<number>`count(*) filter (where (${entries.audioUkAssetId} is null or ${entries.audioUsAssetId} is null) and ${entries.audioError} is null)::int`,
      failedVoices: sql<number>`count(*) filter (where ${entries.audioError} is not null)::int`,
      machineTranslations: sql<number>`count(*) filter (where ${entries.translations}->'vi'->>'source' = 'ai')::int`,
      withoutVietnamese: sql<number>`count(*) filter (where not jsonb_exists(${entries.translations}, 'vi') or ${entries.translations}->'vi'->>'source' = 'fake')::int`,
    })
    .from(entries)
    .where(eq(entries.siteId, siteId));
  const [lessons] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.resourceLocalizations)
    .innerJoin(schema.resources, eq(schema.resources.id, schema.resourceLocalizations.resourceId))
    .where(
      and(
        eq(schema.resourceLocalizations.siteId, siteId),
        isNull(schema.resources.archivedAt),
        sql`${schema.resourceLocalizations.publishedRevisionId} is not null`,
        sql`not exists (select 1 from jobs j where j.site_id = ${schema.resourceLocalizations.siteId} and j.idempotency_key = ${WORDS_KEY} || ${schema.resourceLocalizations.publishedRevisionId})`
      )
    );
  const [phraseCounts] = await db
    .select({
      waiting: sql<number>`count(*) filter (where (${phrases.audioUkAssetId} is null or ${phrases.audioUsAssetId} is null) and ${phrases.audioError} is null)::int`,
      failed: sql<number>`count(*) filter (where ${phrases.audioError} is not null)::int`,
    })
    .from(phrases)
    .where(eq(phrases.siteId, siteId));
  const share = s.charactersLimit ? (s.charactersUsed ?? 0) / s.charactersLimit : null;
  const base = counts ?? {
    entries: 0,
    waitingVoices: 0,
    failedVoices: 0,
    machineTranslations: 0,
    withoutVietnamese: 0,
  };
  return {
    ...base,
    waitingVoices: base.waitingVoices + (phraseCounts?.waiting ?? 0),
    failedVoices: base.failedVoices + (phraseCounts?.failed ?? 0),
    lessonsWithoutWords: lessons?.n ?? 0,
    voiceUk: s.voiceUk,
    voiceUs: s.voiceUs,
    paused: s.paused,
    charactersUsed: s.charactersUsed,
    charactersLimit: s.charactersLimit,
    usageCheckedAt: s.usageCheckedAt,
    warning: s.paused || (share !== null && share >= USAGE_WARN),
    details: await detailsProgress(db, siteId),
    wordBank: await wordBankSize(db, siteId),
  };
}

/** Entries for the admin page: matching words first, most recent otherwise. */
export async function searchEntries(db: Database, siteId: string, search: string, first: number) {
  const q = search.trim().toLowerCase();
  return db
    .select()
    .from(entries)
    .where(and(eq(entries.siteId, siteId), q ? ilike(entries.word, `${q.replace(/[%_\\]/g, "")}%`) : undefined))
    .orderBy(q ? asc(entries.word) : desc(entries.createdAt), asc(entries.word))
    .limit(Math.min(Math.max(first, 1), 100));
}

/** Words for every published lesson that has none yet (lessons published before the Quick dictionary). */
export async function addWordsFromPublished(db: Database, actorUserId: string | null, siteId: string) {
  return db.transaction(async (tx) => {
    const rows = await tx
      .select({ revision: schema.resourceRevisions })
      .from(schema.resourceLocalizations)
      .innerJoin(schema.resources, eq(schema.resources.id, schema.resourceLocalizations.resourceId))
      .innerJoin(
        schema.resourceRevisions,
        eq(schema.resourceRevisions.id, schema.resourceLocalizations.publishedRevisionId)
      )
      .where(
        and(
          eq(schema.resourceLocalizations.siteId, siteId),
          isNull(schema.resources.archivedAt),
          sql`not exists (select 1 from jobs j where j.site_id = ${schema.resourceRevisions.siteId} and j.idempotency_key = ${WORDS_KEY} || ${schema.resourceRevisions.id})`
        )
      );
    let queued = 0;
    for (const { revision } of rows) {
      if (await queueLessonWords(tx, revision, actorUserId)) queued++;
      await queueLessonPhrases(tx, revision); // and its Lexical Vocabulary items (ADR 0015)
    }
    await audit(tx, {
      siteId,
      actorUserId,
      action: "dictionary.lessons_added",
      entityType: "site",
      entityId: siteId,
      data: { lessons: queued },
    });
    return queued;
  });
}

export type EntryEdit = {
  ipaUk?: string | null;
  ipaUs?: string | null;
  definition?: string | null;
  vietnamese?: string | null;
};

/** An editor's correction (any lesson using the word shows it). An edited translation is the editor's own. */
export async function updateEntry(db: Database, actorUserId: string | null, siteId: string, id: string, e: EntryEdit) {
  const clean = (s: string | null | undefined, max: number) => {
    if (s === undefined) return undefined;
    const t = (s ?? "").replace(/\s+/g, " ").trim();
    if (t.length > max) throw invalid(`Up to ${max} characters`);
    return t || null;
  };
  return db.transaction(async (tx) => {
    const entry = await entryById(tx, siteId, id);
    if (!entry) throw notFound("Dictionary word");
    const vi = clean(e.vietnamese, 200);
    const translations = { ...entry.translations };
    if (vi !== undefined) {
      if (vi) translations["vi"] = { text: vi, source: "editor" };
      else delete translations["vi"];
    }
    const [row] = await tx
      .update(entries)
      .set({
        ...(e.ipaUk !== undefined ? { ipaUk: clean(e.ipaUk, 100) } : {}),
        ...(e.ipaUs !== undefined ? { ipaUs: clean(e.ipaUs, 100) } : {}),
        ...(e.definition !== undefined ? { definition: clean(e.definition, 300) } : {}),
        translations,
      })
      .where(eq(entries.id, id))
      .returning();
    if (!row) throw notFound("Dictionary word");
    await audit(tx, {
      siteId,
      actorUserId,
      action: "dictionary.entry_edited",
      entityType: "dictionary_entry",
      entityId: id,
      data: { word: entry.word },
    });
    return row;
  });
}

/** Voices words again (the current voices): their old files stay until nothing uses them. */
export async function revoice(db: Database, actorUserId: string | null, siteId: string, ids: string[] | "all") {
  return db.transaction(async (tx) => {
    const where =
      ids === "all"
        ? eq(entries.siteId, siteId)
        : and(
            eq(entries.siteId, siteId),
            inArray(entries.id, ids.length ? ids : ["00000000-0000-0000-0000-000000000000"])
          );
    const changed = await tx
      .update(entries)
      .set({ audioUkAssetId: null, audioUsAssetId: null, audioError: null })
      .where(where)
      .returning({ id: entries.id });
    if (ids !== "all" && changed.length !== new Set(ids).size) throw notFound("Dictionary word");
    if (ids === "all") {
      await tx
        .update(phrases)
        .set({ audioUkAssetId: null, audioUsAssetId: null, audioError: null })
        .where(eq(phrases.siteId, siteId));
    }
    await audit(tx, {
      siteId,
      actorUserId,
      action: "dictionary.revoiced",
      entityType: "site",
      entityId: siteId,
      data: { words: ids === "all" ? "all" : ids },
    });
    await queueVoicing(tx, siteId);
    return changed.length;
  });
}

/** Chooses the voices words are said in (new words get them; voicing again uses them too). */
export async function setVoices(
  db: Database,
  catalog: VoiceCatalog,
  actorUserId: string | null,
  siteId: string,
  voiceUk: string,
  voiceUs: string
) {
  const voices = await catalog.voices();
  const uk = voices.find((v) => v.id === voiceUk);
  const us = voices.find((v) => v.id === voiceUs);
  if (!uk || uk.accent !== "uk" || !us || us.accent !== "us") throw invalid("Choose a UK voice and a US voice");
  return db.transaction(async (tx) => {
    await settingsFor(tx, siteId);
    await tx.update(settings).set({ voiceUk, voiceUs }).where(eq(settings.siteId, siteId));
    await audit(tx, {
      siteId,
      actorUserId,
      action: "dictionary.voices_chosen",
      entityType: "site",
      entityId: siteId,
      data: { voiceUk, voiceUs },
    });
    await queueVoicing(tx, siteId);
    return true;
  });
}

/** Resumes voicing after the credit stop (the worker checks the credits again before voicing anything). */
export async function resumeVoicing(db: Database, actorUserId: string | null, siteId: string) {
  return db.transaction(async (tx) => {
    await settingsFor(tx, siteId);
    await tx.update(settings).set({ paused: false, usageCheckedAt: null }).where(eq(settings.siteId, siteId));
    await audit(tx, {
      siteId,
      actorUserId,
      action: "dictionary.voicing_resumed",
      entityType: "site",
      entityId: siteId,
      data: {},
    });
    await queueVoicing(tx, siteId);
    return true;
  });
}
