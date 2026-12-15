import { schema, type Database } from "@english/database";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { invalid, notFound } from "../../errors";
import { audit } from "../audit";
import { enqueue, markSucceeded, type JobRow } from "../jobs/service";
import { isLooking } from "../lexicon/suggestions";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type DictionaryDetails = schema.DictionaryDetails;
const { dictionaryEntries: entries, dictionaryReference: reference, dictionarySettings: settings } = schema;

/**
 * Word details (ADR 0044): for each Quick dictionary word, its everyday meanings, word family and synonyms, each with
 * an example sentence. Wiktionary gives the candidates (kept with the reference data); the local AI (Qwen3-14B)
 * picks the ones that fit and writes the examples. Learners see them at once, marked as AI-made.
 *
 * Paced for this Mac (ADR 0045): a chunk of 10 words at a time, the word bank's most common words first, then the
 * lesson words; after each chunk a rest (5 minutes) before the next. An admin approves batches of chunks: when the
 * approved chunks are used up, it waits for the next approval.
 */
export const DETAILS_JOB = "dictionary.details";
export const DETAILS_CHUNK = 10;
/** The rest after each chunk, so the computer can cool down. The test stack sets 0. */
const restSeconds = () => {
  const n = Number(process.env["DETAILS_REST_SECONDS"] ?? 300);
  return Number.isFinite(n) && n >= 0 ? n : 300;
};
/** At most this many chunks approved ahead. */
const MAX_APPROVED = 50;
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

const NEEDS_DETAILS = sql`${entries.pos} in ('noun', 'verb', 'adj', 'adv') and ${entries.word} ~ '^[a-z]+$'`;

/** What the AI gets for a word: the list's learner definition and the entry's meaning first, then Wiktionary's. */
async function itemFor(
  tx: Tx,
  m: { id: string; word: string; pos: string; definition: string | null; commonDefinition: string | null }
) {
  const found = await candidatesFor(tx, m.word, m.pos);
  const meanings = [...new Set([m.commonDefinition, m.definition, ...found.meanings].filter((x): x is string => !!x))];
  return {
    entryId: m.id,
    word: m.word,
    pos: m.pos,
    meanings: meanings.slice(0, 6),
    synonyms: found.synonyms,
    family: found.family,
  };
}

const wordFields = {
  id: entries.id,
  word: entries.word,
  pos: entries.pos,
  definition: entries.definition,
  commonDefinition: entries.commonDefinition,
};

/**
 * The next chunk of words without details, if an approved chunk is left (one chunk at a time; the next is queued
 * when it's done, after the rest).
 */
export async function queueDetails(tx: Tx, siteId: string, delaySeconds = 0) {
  if (await isLooking(tx, siteId, detailsKey(siteId))) return null;
  const [allowance] = await tx
    .select({ left: settings.detailsChunksLeft })
    .from(settings)
    .where(eq(settings.siteId, siteId));
  if (!allowance || allowance.left <= 0) return null;
  const missing = await tx
    .select(wordFields)
    .from(entries)
    .where(
      and(
        eq(entries.siteId, siteId),
        isNull(entries.detailsError),
        or(isNull(entries.details), sql`${entries.details}->>'source' = 'fake'`),
        // Everyday words: the ones a learner looks up with a meaning to show.
        NEEDS_DETAILS
      )
    )
    // Missing ones first (the test stack's stand-ins are only replaced by the real AI), then the word bank by
    // frequency, then lesson words.
    .orderBy(
      sql`${entries.details} is not null`,
      sql`${entries.commonRank} asc nulls last`,
      asc(entries.createdAt),
      asc(entries.word)
    )
    .limit(DETAILS_CHUNK);
  if (!missing.length) return null;
  const items = [];
  for (const m of missing) items.push(await itemFor(tx, m));
  await tx
    .update(settings)
    .set({ detailsChunksLeft: sql`${settings.detailsChunksLeft} - 1` })
    .where(eq(settings.siteId, siteId));
  return enqueue(tx, {
    siteId,
    type: DETAILS_JOB,
    idempotencyKey: `${detailsKey(siteId)}${Date.now()}`,
    createdBy: null,
    maxAttempts: 2,
    delaySeconds,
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
  // The next chunk, after a rest, while chunks are approved and the model answers.
  if (parsed.data.ai && saved + failed > 0) await queueDetails(tx, job.siteId, restSeconds());
  return true;
}

/**
 * How far the words' details have got: all words and the word bank's, the approved chunks left, and when the next
 * chunk starts (during a rest).
 */
export async function detailsProgress(db: Tx | Database, siteId: string) {
  const [row] = await db
    .select({
      total: sql<number>`count(*)::int`,
      done: sql<number>`count(*) filter (where ${entries.details} is not null)::int`,
      failed: sql<number>`count(*) filter (where ${entries.detailsError} is not null)::int`,
      commonTotal: sql<number>`count(*) filter (where ${entries.commonRank} is not null)::int`,
      commonDone: sql<number>`count(*) filter (where ${entries.commonRank} is not null and ${entries.details} is not null)::int`,
    })
    .from(entries)
    .where(and(eq(entries.siteId, siteId), NEEDS_DETAILS));
  const [allowance] = await db
    .select({ left: settings.detailsChunksLeft })
    .from(settings)
    .where(eq(settings.siteId, siteId));
  const [next] = await db
    .select({ at: schema.jobs.availableAt, status: schema.jobs.status })
    .from(schema.jobs)
    .where(
      and(
        eq(schema.jobs.siteId, siteId),
        eq(schema.jobs.type, DETAILS_JOB),
        inArray(schema.jobs.status, ["QUEUED", "RUNNING"])
      )
    )
    .orderBy(asc(schema.jobs.availableAt))
    .limit(1);
  const done = row?.done ?? 0;
  const failed = row?.failed ?? 0;
  const total = row?.total ?? 0;
  const chunksLeft = allowance?.left ?? 0;
  return {
    total,
    done,
    failed,
    commonTotal: row?.commonTotal ?? 0,
    commonDone: row?.commonDone ?? 0,
    working: !!next,
    chunksLeft,
    /** A chunk waits for its rest to end. */
    restingUntil: next?.status === "QUEUED" && next.at > new Date() ? next.at : null,
    /** Nothing approved is left, but words are: an admin's approval carries on. */
    waitingForApproval: !next && chunksLeft <= 0 && done + failed < total,
  };
}

/**
 * The admin's controls: `approve` more chunks (5 or 10) and carry on; `retryFailed` also tries the words the AI
 * couldn't do again; `entryId` makes that one word's details again at once (not counted as a chunk).
 */
export async function makeDetails(
  db: Database,
  actorUserId: string | null,
  siteId: string,
  options: { entryId?: string; retryFailed?: boolean; approve?: number } = {}
) {
  return db.transaction(async (tx) => {
    if (options.entryId) {
      const [word] = await tx
        .update(entries)
        .set({ details: null, detailsError: null })
        .where(and(eq(entries.id, options.entryId), eq(entries.siteId, siteId)))
        .returning(wordFields);
      if (!word) throw notFound("Word");
      await enqueue(tx, {
        siteId,
        type: DETAILS_JOB,
        idempotencyKey: `dictionary-details-one:${word.id}:${Date.now()}`,
        createdBy: actorUserId,
        maxAttempts: 2,
        payload: { items: [await itemFor(tx, word)] },
      });
    } else {
      if (options.retryFailed) {
        await tx
          .update(entries)
          .set({ detailsError: null })
          .where(and(eq(entries.siteId, siteId), sql`${entries.detailsError} is not null`));
      }
      const approve = Math.min(Math.max(Math.trunc(options.approve ?? 0), 0), MAX_APPROVED);
      if (approve) {
        await tx
          .insert(settings)
          .values({ siteId, detailsChunksLeft: approve })
          .onConflictDoUpdate({
            target: settings.siteId,
            set: { detailsChunksLeft: sql`least(${settings.detailsChunksLeft} + ${approve}, ${MAX_APPROVED})` },
          });
      }
      await queueDetails(tx, siteId);
    }
    await audit(tx, {
      siteId,
      actorUserId,
      action: "dictionary.details_asked",
      entityType: options.entryId ? "dictionary_entry" : "site",
      entityId: options.entryId ?? siteId,
      data: { retryFailed: !!options.retryFailed, approve: options.approve ?? 0 },
    });
    return detailsProgress(tx, siteId);
  });
}
