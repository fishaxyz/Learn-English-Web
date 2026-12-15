import { schema, type Database } from "@english/database";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { invalid, notFound } from "../../errors";
import { audit } from "../audit";
import { enqueue, markSucceeded, type JobRow } from "../jobs/service";
import { isLooking } from "../lexicon/suggestions";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type DictionaryDetails = schema.DictionaryDetails;
const { dictionaryEntries: entries, dictionaryReference: reference } = schema;

/**
 * Word details (ADR 0044): for each Quick dictionary word, its everyday meanings, word family and synonyms, each with
 * an example sentence. Wiktionary gives the candidates (kept with the reference data); the local AI (Qwen3-14B)
 * picks the ones that fit and writes the examples. Learners see them at once, marked as AI-made.
 *
 * One small batch of words at a time: when it's done, the next is queued, until every word has them.
 */
export const DETAILS_JOB = "dictionary.details";
const DETAILS_BATCH = 4;
const detailsKey = (siteId: string) => `dictionary-details:${siteId}:`;
/** Family words hold the word's first letters (decide → decision, indecisive; company → accompany; not "impinge"). */
const STEM = 4;
const MAX_CANDIDATES = 16;
/** Words only: single words, hyphenated ones are left out. */
const PLAIN = /^[a-z]{3,}$/;

const shareStem = (candidate: string, word: string) => candidate.includes(word.slice(0, STEM));
/** The word's own grammar forms (accepted, accepting, accepts) aren't its family. */
const isForm = (candidate: string, word: string) =>
  ["s", "es", "d", "ed", "ing"].some(
    (end) => candidate === `${word}${end}` || candidate === `${word.replace(/e$/, "")}${end}`
  );

/**
 * What the AI may pick from for one word: Wiktionary's meanings, its synonyms and its family, with the family's family
 * too (decide → decisive → decisively) holding the word's first letters. Only words Wiktionary translates (a sign
 * they're in common use). Shortest family words first: everyday words tend to be short.
 */
export async function candidatesFor(db: Tx | Database, word: string, pos: string) {
  const rows = await db.select().from(reference).where(eq(reference.word, word));
  const own = rows.find((r) => r.pos === pos) ?? rows[0];
  const firstHop = [...new Set(rows.flatMap((r) => r.family))].filter((w) => PLAIN.test(w) && shareStem(w, word));
  const secondHop = firstHop.length
    ? (await db.select({ family: reference.family }).from(reference).where(inArray(reference.word, firstHop))).flatMap(
        (r) => r.family
      )
    : [];
  const family = [...new Set([...firstHop, ...secondHop])].filter(
    (w) => w !== word && PLAIN.test(w) && shareStem(w, word) && !isForm(w, word)
  );
  const synonyms = [...new Set(own?.synonyms ?? [])].filter((w) => w !== word);
  const known = new Set(
    family.length || synonyms.length
      ? (
          await db
            .select({ word: reference.word })
            .from(reference)
            // Words Wiktionary translates: rare and technical ones (impactor, impaction) usually have none.
            .where(
              and(inArray(reference.word, [...family, ...synonyms]), sql`${reference.translations} <> '{}'::jsonb`)
            )
        ).map((r) => r.word)
      : []
  );
  const pick = (list: string[]) =>
    list
      .filter((w) => known.has(w))
      .sort((a, b) => a.length - b.length)
      .slice(0, MAX_CANDIDATES);
  return {
    meanings: own?.senses.length ? own.senses : own?.definition ? [own.definition] : [],
    synonyms: synonyms.filter((w) => known.has(w)).slice(0, MAX_CANDIDATES),
    family: pick(family),
  };
}

/** The next words without details, for the local AI (one batch; the next follows when it's done). */
export async function queueDetails(tx: Tx, siteId: string) {
  if (await isLooking(tx, siteId, detailsKey(siteId))) return null;
  const missing = await tx
    .select({ id: entries.id, word: entries.word, pos: entries.pos, definition: entries.definition })
    .from(entries)
    .where(
      and(
        eq(entries.siteId, siteId),
        isNull(entries.detailsError),
        or(isNull(entries.details), sql`${entries.details}->>'source' = 'fake'`),
        // Everyday words: the ones a learner looks up with a meaning to show.
        sql`${entries.pos} in ('noun', 'verb', 'adj', 'adv')`,
        sql`${entries.word} ~ '^[a-z]+$'`
      )
    )
    // Missing ones first: the test stack's stand-ins are only replaced by the real AI.
    .orderBy(sql`${entries.details} is not null`, asc(entries.createdAt), asc(entries.word))
    .limit(DETAILS_BATCH);
  if (!missing.length) return null;
  const items = [];
  for (const m of missing) {
    const found = await candidatesFor(tx, m.word, m.pos);
    items.push({
      entryId: m.id,
      word: m.word,
      pos: m.pos,
      meanings:
        m.definition && !found.meanings.includes(m.definition) ? [m.definition, ...found.meanings] : found.meanings,
      synonyms: found.synonyms,
      family: found.family,
    });
  }
  return enqueue(tx, {
    siteId,
    type: DETAILS_JOB,
    idempotencyKey: `${detailsKey(siteId)}${Date.now()}`,
    createdBy: null,
    maxAttempts: 2,
    payload: { items },
  });
}

const example = z.strictObject({
  text: z.string().min(3).max(300),
  start: z.number().int().min(0),
  end: z.number().int().min(1),
});
const detailsResult = z.strictObject({
  ai: z.boolean(),
  fake: z.boolean().optional(),
  model: z.string().max(100).nullable().optional(),
  items: z
    .array(
      z.strictObject({
        entryId: z.string(),
        error: z.string().max(300).optional(),
        meanings: z
          .array(z.strictObject({ definition: z.string().min(1).max(300), example }))
          .max(4)
          .optional(),
        family: z
          .array(z.strictObject({ word: z.string().min(1).max(60), pos: z.string().max(20), example }))
          .max(6)
          .optional(),
        synonyms: z
          .array(z.strictObject({ word: z.string().min(1).max(60), example }))
          .max(6)
          .optional(),
      })
    )
    .max(20),
});

/** An example is usable when its marked part is inside the sentence (code points, as the website counts them). */
const fits = (e: z.infer<typeof example>) => e.end > e.start && e.end <= [...e.text].length;

/**
 * The AI's details: saved for the words asked about, where there are none yet (or the test stack's stand-ins). Only
 * words that were among the candidates are kept. A word it couldn't do keeps its reason until an editor asks again.
 */
export async function completeDetailsJob(tx: Tx, job: JobRow, raw: unknown) {
  const parsed = detailsResult.safeParse(raw);
  if (!parsed.success) throw invalid("The job's result isn't valid");
  const asked = new Map(
    (job.payloadJson as { items: { entryId: string; synonyms: string[]; family: string[] }[] }).items.map((i) => [
      i.entryId,
      i,
    ])
  );
  let saved = 0;
  let failed = 0;
  for (const item of parsed.data.items) {
    const ask = asked.get(item.entryId);
    if (!ask) continue;
    const open = and(
      eq(entries.id, item.entryId),
      eq(entries.siteId, job.siteId),
      parsed.data.fake
        ? isNull(entries.details)
        : or(isNull(entries.details), sql`${entries.details}->>'source' = 'fake'`)
    );
    const meanings = (item.meanings ?? []).filter((m) => fits(m.example));
    if (item.error || !meanings.length) {
      failed += (
        await tx
          .update(entries)
          .set({ detailsError: (item.error ?? "No meaning with a usable example.").slice(0, 300) })
          .where(open)
          .returning({ id: entries.id })
      ).length;
      continue;
    }
    const details: DictionaryDetails = {
      meanings,
      family: (item.family ?? []).filter((f) => ask.family.includes(f.word) && fits(f.example)),
      synonyms: (item.synonyms ?? []).filter((s) => ask.synonyms.includes(s.word) && fits(s.example)),
      source: parsed.data.fake ? "fake" : "ai",
      model: parsed.data.model ?? null,
      madeAt: new Date().toISOString(),
    };
    saved += (await tx.update(entries).set({ details, detailsError: null }).where(open).returning({ id: entries.id }))
      .length;
  }
  await markSucceeded(tx, job, { saved, failed, ai: parsed.data.ai });
  // The next batch, while the model answers.
  if (parsed.data.ai && saved + failed > 0) await queueDetails(tx, job.siteId);
  return true;
}

/** How far the words' details have got: words with them, words the AI couldn't do, and all the words that get them. */
export async function detailsProgress(db: Tx | Database, siteId: string) {
  const [row] = await db
    .select({
      total: sql<number>`count(*)::int`,
      done: sql<number>`count(*) filter (where ${entries.details} is not null)::int`,
      failed: sql<number>`count(*) filter (where ${entries.detailsError} is not null)::int`,
    })
    .from(entries)
    .where(
      and(
        eq(entries.siteId, siteId),
        sql`${entries.pos} in ('noun', 'verb', 'adj', 'adv')`,
        sql`${entries.word} ~ '^[a-z]+$'`
      )
    );
  return {
    total: row?.total ?? 0,
    done: row?.done ?? 0,
    failed: row?.failed ?? 0,
    working: await isLooking(db, siteId, detailsKey(siteId)),
  };
}

/**
 * "Make word details": starts (or carries on) the batches. With `entryId`, makes that word's again (an editor's
 * "make again"); with `retryFailed`, the words the AI couldn't do are tried again.
 */
export async function makeDetails(
  db: Database,
  actorUserId: string | null,
  siteId: string,
  options: { entryId?: string; retryFailed?: boolean } = {}
) {
  return db.transaction(async (tx) => {
    if (options.entryId) {
      const done = await tx
        .update(entries)
        .set({ details: null, detailsError: null })
        .where(and(eq(entries.id, options.entryId), eq(entries.siteId, siteId)))
        .returning({ id: entries.id });
      if (!done.length) throw notFound("Word");
    } else if (options.retryFailed) {
      await tx
        .update(entries)
        .set({ detailsError: null })
        .where(and(eq(entries.siteId, siteId), sql`${entries.detailsError} is not null`));
    }
    await queueDetails(tx, siteId);
    await audit(tx, {
      siteId,
      actorUserId,
      action: "dictionary.details_asked",
      entityType: options.entryId ? "dictionary_entry" : "site",
      entityId: options.entryId ?? siteId,
      data: { retryFailed: !!options.retryFailed },
    });
    return detailsProgress(tx, siteId);
  });
}
