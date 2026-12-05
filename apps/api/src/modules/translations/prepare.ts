import { schema, type Database } from "@english/database";
import { and, desc, eq, inArray, like, or, sql } from "drizzle-orm";
import { conflict } from "../../errors";
import type { RevisionModel } from "../../models";
import { one } from "../../rows";
import { analysesFor, prefix as analysisPrefix, queueAnalysis } from "../analysis/service";
import { lockLocalization } from "../resources/editorial";
import { scriptHash } from "../lexicon/suggestions";
import type { RichTextDocument } from "../rich-text";
import { prefix as linkPrefix, queueChunkLinks } from "./chunk-links";
import { chunkTranslationsFor, prefix as chunkPrefix, queueChunks } from "./chunks";
import { prefix as translatePrefix, queueTranslation, sentencesOfDoc, translationsFor } from "./service";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Database | Tx;
type Revision = Pick<RevisionModel, "id" | "siteId" | "richText">;

/**
 * Translation and grammar, made automatically (ADR 0032), one step at a time (ADR 0033). Opening the Publish step
 * starts it: the Vietnamese sentence translation (the local language model), then Analysis Mode (spaCy), then the
 * chunk-by-chunk translations and their chunk links. Each step waits for the one before and a pause after it, so the
 * computer isn't kept busy without a break; the voice-over opens after a last pause. Every result is approved as it
 * comes; editors can still edit any of it. Only sentences without one are done, so a script change redoes just what
 * changed. Publishing waits while any of it is still being made.
 */
export const AUTO_LOCALE = "vi";

/**
 * On, except where no worker will come: the sample lessons the seed publishes straight away, and the API tests (which
 * turn it on to test it). Nothing else turns it off.
 */
let automatic = true;
export function setAutomaticPreparation(on: boolean) {
  automatic = on;
}
/** Whether a reading's translation and grammar wait for the Publish step (else they're queued as before). */
export const isAutomatic = () => automatic;
/** Runs `work` with it off, then puts it back as it was. */
export async function withoutAutomaticPreparation<T>(work: () => Promise<T>): Promise<T> {
  const before = automatic;
  automatic = false;
  try {
    return await work();
  } finally {
    automatic = before;
  }
}

/** The pause after each step (PREPARATION_COOLDOWN_SECONDS; three minutes unless set). */
let cooldownSeconds = 180;
export function setPreparationCooldown(seconds: number) {
  cooldownSeconds = Math.max(0, seconds);
}

const prefixes = (revisionId: string) => [
  translatePrefix(revisionId, AUTO_LOCALE),
  analysisPrefix(revisionId),
  chunkPrefix(revisionId, AUTO_LOCALE),
  linkPrefix(revisionId, AUTO_LOCALE),
];
const keyLike = (keys: string[]) => or(...keys.map((k) => like(schema.jobs.idempotencyKey, `${k}%`)));

/** Whether one of these jobs is queued (perhaps waiting out a pause) or running for the revision. */
async function busy(db: Db, siteId: string, keys: string[]) {
  const [job] = await db
    .select({ id: schema.jobs.id })
    .from(schema.jobs)
    .where(and(eq(schema.jobs.siteId, siteId), keyLike(keys), inArray(schema.jobs.status, ["QUEUED", "RUNNING"])))
    .limit(1);
  return Boolean(job);
}

/** Whether any of the translation and grammar work is still being made (or waiting its turn) for this revision. */
export const isPreparing = (db: Db, revision: Pick<RevisionModel, "id" | "siteId">) =>
  busy(db, revision.siteId, prefixes(revision.id));

/** The steps, in order. Each queues what's missing (a job) or nothing (null). */
const STEPS = ["translate", "analysis", "chunks", "links"] as const;
type Step = (typeof STEPS)[number];
const STEP_NAMES = { translate: "TRANSLATE", analysis: "ANALYSIS", chunks: "CHUNKS", links: "LINKS" } as const;

function queueStep(tx: Tx, step: Step, revision: Revision, actor: string | null, again: boolean, delay?: number) {
  switch (step) {
    case "translate":
      return queueTranslation(tx, revision, AUTO_LOCALE, actor, again, delay);
    case "analysis":
      return queueAnalysis(tx, revision, actor, again, delay);
    case "chunks":
      return queueChunks(tx, revision, AUTO_LOCALE, actor, delay);
    case "links":
      return queueChunkLinks(tx, revision, AUTO_LOCALE, actor, false, delay);
  }
}

/** Queues the first of these steps that has something missing; the others follow when it's done. */
async function queueFirst(tx: Tx, steps: readonly Step[], revision: Revision, actor: string | null, again = false) {
  for (const step of steps) if (await queueStep(tx, step, revision, actor, again)) return step;
  return null;
}

/**
 * The Publish step was opened: the work starts, with the first step that's missing. Nothing happens while it's
 * already under way, or when the sentence translation and the analysis were already made (or tried) for this script:
 * then only Try again starts it.
 */
export async function startPreparation(db: Database, actorUserId: string | null, localizationId: string) {
  if (!automatic) return false;
  return db.transaction(async (tx) => {
    const draft = await draftOf(tx, localizationId);
    if (!draft || draft.status !== "DRAFT" || !(await isReadingRevision(tx, draft))) return false;
    if (!sentencesOfDoc(draft.richText as RichTextDocument).length) return false;
    if (await isPreparing(tx, draft)) return false;
    // Made (or tried) for this script already: Try again is for the rest.
    const hash = scriptHash(draft.richText as RichTextDocument);
    const tried = [`${translatePrefix(draft.id, AUTO_LOCALE)}${hash}`, `${analysisPrefix(draft.id)}${hash}`];
    const [job] = await tx
      .select({ id: schema.jobs.id })
      .from(schema.jobs)
      .where(and(eq(schema.jobs.siteId, draft.siteId), keyLike(tried)))
      .limit(1);
    if (job) return false;
    return Boolean(await queueFirst(tx, ["translate", "analysis"], draft, actorUserId));
  });
}

/**
 * After a step's job is done: the next step that has something missing, after the pause. Chunks come after the
 * sentence translation (it helps the model choose agreeing words); links need both a translation and the chunks.
 */
export async function prepareNext(
  tx: Tx,
  job: { revisionId: string; locale?: string; createdBy: string | null },
  finished: Step
) {
  const [revision] = await tx
    .select()
    .from(schema.resourceRevisions)
    .where(eq(schema.resourceRevisions.id, job.revisionId));
  if (!revision || revision.status !== "DRAFT") return;
  const locale = job.locale ?? AUTO_LOCALE;
  // Outside the automatic work (tests, other languages, other kinds of lesson), new translations still get their
  // chunk links (ADR 0022), straight away.
  if (!automatic || locale !== AUTO_LOCALE || !(await isReadingRevision(tx, revision))) {
    if (finished === "translate") await queueChunkLinks(tx, revision, locale, job.createdBy);
    return;
  }
  if (await isPreparing(tx, revision)) return; // another step is already under way
  const next = STEPS.slice(STEPS.indexOf(finished) + 1);
  // Only ever forwards, so a fresh job key (`again`) can't repeat a step: it just isn't skipped for an older attempt.
  for (const step of next) if (await queueStep(tx, step, revision, null, true, cooldownSeconds)) return;
}

/** Where the work stands: the step under way (or waiting out its pause, until when), or when the last one ended. */
async function progressOf(db: Db, revision: Pick<RevisionModel, "id" | "siteId">) {
  const jobs = await db
    .select({
      key: schema.jobs.idempotencyKey,
      status: schema.jobs.status,
      availableAt: schema.jobs.availableAt,
      // Timed by the database's clock, as claiming is.
      waiting: sql<boolean>`${schema.jobs.availableAt} > now()`,
      pauseEnds: sql<Date>`${schema.jobs.updatedAt} + make_interval(secs => ${cooldownSeconds})`.mapWith(
        schema.jobs.updatedAt
      ),
      paused: sql<boolean>`${schema.jobs.updatedAt} + make_interval(secs => ${cooldownSeconds}) > now()`,
    })
    .from(schema.jobs)
    .where(and(eq(schema.jobs.siteId, revision.siteId), keyLike(prefixes(revision.id))))
    .orderBy(desc(schema.jobs.updatedAt));
  const active = jobs.find((j) => j.status === "QUEUED" || j.status === "RUNNING");
  if (active) {
    const step = STEPS[prefixes(revision.id).findIndex((p) => active.key.startsWith(p))] ?? null;
    const waiting = active.status === "QUEUED" && active.waiting;
    return { step, startsAt: waiting ? active.availableAt : null, voiceOverAt: null };
  }
  const last = jobs[0];
  return { step: null, startsAt: null, voiceOverAt: last?.paused ? last.pauseEnds : null };
}

/** For the Publish step: how far the translation and grammar work has got. */
export async function preparationOf(db: Database, revision: RevisionModel) {
  const [translations, analysis, chunks, progress] = await Promise.all([
    translationsFor(db, revision, AUTO_LOCALE),
    analysesFor(db, revision),
    chunkTranslationsFor(db, revision, AUTO_LOCALE),
    progressOf(db, revision),
  ]);
  const analysed = analysis.sentences.filter((s) => s.analysis?.status === "APPROVED");
  return {
    locale: AUTO_LOCALE,
    working: progress.step !== null,
    step: progress.step ? STEP_NAMES[progress.step] : null,
    startsAt: progress.startsAt,
    voiceOverAt: progress.voiceOverAt,
    sentences: translations.sentences.length,
    translated: translations.sentences.filter((s) => s.translation?.status === "APPROVED").length,
    analysed: analysed.length,
    unsure: analysed.filter((s) => s.analysis?.unsure).length,
    chunkable: chunks.sentences.length,
    chunked: chunks.sentences.filter((s) => s.status === "APPROVED").length,
    usedLanguageModel: translations.usedLanguageModel,
  };
}

/** The localization's draft, if it has one (locked: one start at a time). */
async function draftOf(tx: Tx, localizationId: string) {
  const l = await lockLocalization(tx, localizationId);
  if (!l.draftRevisionId) return null;
  return one(
    await tx.select().from(schema.resourceRevisions).where(eq(schema.resourceRevisions.id, l.draftRevisionId))
  );
}

async function isReadingRevision(tx: Db, revision: { localizationId: string }) {
  const [r] = await tx
    .select({ kind: schema.resources.kind })
    .from(schema.resourceLocalizations)
    .innerJoin(schema.resources, eq(schema.resources.id, schema.resourceLocalizations.resourceId))
    .where(eq(schema.resourceLocalizations.id, revision.localizationId));
  return r?.kind === "READING";
}

/** After an editor corrects sentences in Analysis Mode: their chunk translations, then links, are made again. */
export async function prepareChunks(db: Database, localizationId: string) {
  if (!automatic) return;
  await db.transaction(async (tx) => {
    const draft = await draftOf(tx, localizationId);
    if (!draft || draft.status !== "DRAFT" || (await isPreparing(tx, draft))) return;
    await queueFirst(tx, ["chunks", "links"], draft, null);
  });
}

/** "Try again": the work starts again with the first step that's missing (after the local AI was down, say). */
export async function prepareAgain(db: Database, actorUserId: string | null, localizationId: string) {
  return db.transaction(async (tx) => {
    const draft = await draftOf(tx, localizationId);
    if (!draft) throw conflict("There's no draft: start one first");
    if (draft.status !== "DRAFT") throw conflict("The draft is in review; a reviewer must return it first");
    if (await isPreparing(tx, draft)) throw conflict("The translation and grammar are still being made");
    if (!sentencesOfDoc(draft.richText as RichTextDocument).length) return false;
    await queueFirst(tx, STEPS, draft, actorUserId, true);
    return true;
  });
}

/** Refuses to send a lesson on while its translation and grammar are still being made. */
export async function assertPrepared(tx: Tx, revision: Pick<RevisionModel, "id" | "siteId">) {
  if (await isPreparing(tx, revision)) {
    throw conflict(
      "The Vietnamese translation and the grammar analysis are still being made: publish once they're done"
    );
  }
}
