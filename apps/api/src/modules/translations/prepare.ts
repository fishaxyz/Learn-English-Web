import { schema, type Database } from "@english/database";
import { and, desc, eq, inArray, like, or, sql } from "drizzle-orm";
import { conflict } from "../../errors";
import type { RevisionModel } from "../../models";
import { one } from "../../rows";
import { analysesFor, prefix as analysisPrefix, queueAnalysis } from "../analysis/service";
import { lockLocalization, parseTranslationLocales } from "../resources/editorial";
import type { RichTextDocument } from "../rich-text";
import { prefix as alignPrefix, queueAlign } from "./align";
import { prefix as linkPrefix, queueChunkLinks } from "./chunk-links";
import { chunkTranslationsFor, prefix as chunkPrefix, queueChunks } from "./chunks";
import {
  prefix as translatePrefix,
  queueTranslation,
  sentencesOfDoc,
  TRANSLATION_LOCALES,
  translationsFor,
  type TranslationLocale,
} from "./service";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Database | Tx;
type Revision = Pick<RevisionModel, "id" | "siteId" | "richText" | "translationLocales">;

/**
 * A reading's translation and grammar, made automatically (ADR 0032) from the Script step (ADR 0034), one step at a
 * time with a pause after each (ADR 0033). "Apply" starts it (ADR 0035): the sentence translation into each language
 * the editor chose (the local language model), then Analysis Mode (spaCy), then each language's chunk-by-chunk
 * translation and chunk links. Every result is approved as it comes; editors can still edit any of it. Only
 * sentences without one are done, so a script change redoes just what changed. Publishing waits while any of it is
 * still being made; the voice-over, after a last pause.
 */

/**
 * On, except where no worker will come: the sample lessons the seed publishes straight away, and the API tests (which
 * turn it on to test it). Nothing else turns it off.
 */
let automatic = true;
export function setAutomaticPreparation(on: boolean) {
  automatic = on;
}
/** Whether a reading's translation and grammar are made by this chain (else they're queued as before ADR 0032). */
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

/**
 * How each language's chunk-by-chunk translation is made (ADR 0037): the chunk aligner (one light step that finds each
 * chunk's piece of the sentence translation, and its link), or the language model (chunks, then chunk links). The
 * aligner unless CHUNK_TRANSLATION says "qwen".
 */
export type ChunkMethod = "aligner" | "qwen";
let chunkMethod: ChunkMethod = "aligner";
export function setChunkMethod(method: ChunkMethod) {
  chunkMethod = method;
}

type Kind = "analysis" | "translate" | "chunks" | "links" | "align";
type Step = { kind: "analysis"; locale: null } | { kind: Exclude<Kind, "analysis">; locale: TranslationLocale };
const KIND_NAMES = {
  analysis: "ANALYSIS",
  translate: "TRANSLATE",
  chunks: "CHUNKS",
  links: "LINKS",
  align: "ALIGN",
} as const;
/** Every translation first, then Analysis Mode, then every language's chunk translation (ADR 0035). */
const RANK: Record<Kind, number> = { translate: 0, analysis: 1, chunks: 2, links: 2, align: 2 };

/** The steps for these languages, in order. */
function stepsFor(locales: readonly string[], method: ChunkMethod = chunkMethod): Step[] {
  const langs = TRANSLATION_LOCALES.filter((l) => locales.includes(l));
  return [
    ...langs.map((locale) => ({ kind: "translate" as const, locale })),
    { kind: "analysis" as const, locale: null },
    ...langs.flatMap((locale): Step[] =>
      method === "aligner"
        ? [{ kind: "align", locale }]
        : [
            { kind: "chunks", locale },
            { kind: "links", locale },
          ]
    ),
  ];
}

// Looked up when used, not when this module loads: the modules these come from import this one too.
const prefixOf = (kind: Exclude<Kind, "analysis">) =>
  ({ translate: translatePrefix, chunks: chunkPrefix, links: linkPrefix, align: alignPrefix })[kind];
const keyOf = (step: Step, revisionId: string) =>
  step.kind === "analysis" ? analysisPrefix(revisionId) : prefixOf(step.kind)(revisionId, step.locale);
/** Every step's job key, whatever the languages and the method: one switched or unticked mid-way still counts. */
const everyStep = [...stepsFor(TRANSLATION_LOCALES, "aligner"), ...stepsFor(TRANSLATION_LOCALES, "qwen")];
const allKeys = (revisionId: string) => [...new Set(everyStep.map((s) => keyOf(s, revisionId)))];
const keyLike = (keys: string[]) => or(...keys.map((k) => like(schema.jobs.idempotencyKey, `${k}%`)));
const stepOfKey = (key: string, revisionId: string) =>
  everyStep.find((s) => key.startsWith(keyOf(s, revisionId))) ?? null;

const chainJobs = (siteId: string, revisionId: string) =>
  and(eq(schema.jobs.siteId, siteId), keyLike(allKeys(revisionId)));

/** Whether any of the translation and grammar work is queued (perhaps waiting out a pause) or running. */
export async function isPreparing(db: Db, revision: Pick<RevisionModel, "id" | "siteId">) {
  const [job] = await db
    .select({ id: schema.jobs.id })
    .from(schema.jobs)
    .where(and(chainJobs(revision.siteId, revision.id), inArray(schema.jobs.status, ["QUEUED", "RUNNING"])))
    .limit(1);
  return Boolean(job);
}

function queueStep(tx: Tx, step: Step, revision: Revision, actor: string | null, delay?: number) {
  // Fresh job keys (`again`): the chain only moves forward, so a step never repeats on its own.
  switch (step.kind) {
    case "analysis":
      return queueAnalysis(tx, revision, actor, true, delay);
    case "translate":
      return queueTranslation(tx, revision, step.locale, actor, true, delay);
    case "chunks":
      return queueChunks(tx, revision, step.locale, actor, delay);
    case "links":
      return queueChunkLinks(tx, revision, step.locale, actor, false, delay);
    case "align":
      return queueAlign(tx, revision, step.locale, actor, delay);
  }
}

/** Queues the first of these steps that has something missing; the others follow when it's done. */
async function queueFirst(tx: Tx, steps: Step[], revision: Revision, actor: string | null, delay?: number) {
  for (const step of steps) if (await queueStep(tx, step, revision, actor, delay)) return step;
  return null;
}

/**
 * Starts the work for the saved script, with the first step that's missing. Steps still waiting their turn were made
 * for an older script or choice: they're dropped. If one is running now, the work starts again once it's done.
 */
async function startFor(tx: Tx, revision: Revision, actorUserId: string | null) {
  await tx
    .update(schema.jobs)
    .set({ status: "FAILED", lastError: "Replaced: the script or the languages changed", updatedAt: new Date() })
    .where(and(chainJobs(revision.siteId, revision.id), eq(schema.jobs.status, "QUEUED")));
  if (await isPreparing(tx, revision)) {
    await tx
      .update(schema.resourceRevisions)
      .set({ preparationRestart: true })
      .where(eq(schema.resourceRevisions.id, revision.id));
    return;
  }
  await queueFirst(tx, stepsFor(revision.translationLocales), revision, actorUserId);
}

/**
 * "Apply" in the Script step's Translation section (ADR 0035): the chosen languages are kept, and the work starts on
 * the saved script: each language's translation, then Analysis Mode, then each language's chunks.
 */
export async function applyTranslation(
  db: Database,
  actorUserId: string | null,
  localizationId: string,
  locales: string[]
) {
  const translationLocales = parseTranslationLocales(locales);
  return db.transaction(async (tx) => {
    const draft = await draftOf(tx, localizationId);
    if (!draft) throw conflict("There's no draft: start one first");
    if (draft.status !== "DRAFT") throw conflict("The draft is in review; a reviewer must return it first");
    if (!(await isReadingRevision(tx, draft))) throw conflict("Only readings are translated automatically");
    if (!sentencesOfDoc(draft.richText as RichTextDocument).length) throw conflict("Write and save the script first");
    await tx
      .update(schema.resourceRevisions)
      .set({ translationLocales })
      .where(eq(schema.resourceRevisions.id, draft.id));
    await startFor(tx, { ...draft, translationLocales }, actorUserId);
    return true;
  });
}

/**
 * The script was saved: if the work is under way (it was applied), it carries on for the new script. Otherwise
 * nothing starts until Apply.
 */
export async function scriptChanged(tx: Tx, revision: Revision, actorUserId: string | null) {
  if (!automatic || !(await isPreparing(tx, revision))) return;
  await startFor(tx, revision, actorUserId);
}

/**
 * After a step's job is done: the next step that has something missing, after the pause; or, if the script changed
 * meanwhile, the first one again.
 */
export async function prepareNext(
  tx: Tx,
  job: { revisionId: string; locale?: string; createdBy: string | null },
  finished: Kind
) {
  const [revision] = await tx
    .select()
    .from(schema.resourceRevisions)
    .where(eq(schema.resourceRevisions.id, job.revisionId));
  if (!revision || revision.status !== "DRAFT") return;
  // Outside the automatic work (tests, other kinds of lesson), new translations still get their chunk links
  // (ADR 0022), straight away.
  if (!automatic || !(await isReadingRevision(tx, revision))) {
    if (finished === "translate" && job.locale) await queueChunkLinks(tx, revision, job.locale, job.createdBy);
    return;
  }
  if (await isPreparing(tx, revision)) return; // another step is already under way
  const steps = stepsFor(revision.translationLocales);
  if (revision.preparationRestart) {
    await tx
      .update(schema.resourceRevisions)
      .set({ preparationRestart: false })
      .where(eq(schema.resourceRevisions.id, revision.id));
    await queueFirst(tx, steps, revision, null, cooldownSeconds);
    return;
  }
  const at = steps.findIndex((s) => s.kind === finished && (s.locale ?? undefined) === job.locale);
  // A language unticked while it ran: carry on with the steps after its kind.
  const next =
    at >= 0 ? steps.slice(at + 1) : RANK[finished] < 2 ? steps.filter((s) => RANK[s.kind] > RANK[finished]) : [];
  await queueFirst(tx, next, revision, null, cooldownSeconds);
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
    .where(
      and(chainJobs(revision.siteId, revision.id), inArray(schema.jobs.status, ["QUEUED", "RUNNING", "SUCCEEDED"]))
    )
    .orderBy(desc(schema.jobs.updatedAt));
  const active = jobs.find((j) => j.status === "QUEUED" || j.status === "RUNNING");
  const started = jobs.length > 0;
  if (active) {
    const step = stepOfKey(active.key, revision.id);
    const waiting = active.status === "QUEUED" && active.waiting;
    return { started, step, startsAt: waiting ? active.availableAt : null, voiceOverAt: null };
  }
  const last = jobs[0];
  return { started, step: null, startsAt: null, voiceOverAt: last?.paused ? last.pauseEnds : null };
}

/** For the Script and Publish steps: how far the translation and grammar work has got. */
export async function preparationOf(db: Database, revision: RevisionModel) {
  const locales = TRANSLATION_LOCALES.filter((l) => revision.translationLocales.includes(l));
  const [analysis, progress, languages] = await Promise.all([
    analysesFor(db, revision),
    progressOf(db, revision),
    Promise.all(
      locales.map(async (locale) => {
        const [translations, chunks] = await Promise.all([
          translationsFor(db, revision, locale),
          chunkTranslationsFor(db, revision, locale),
        ]);
        return {
          locale,
          translated: translations.sentences.filter((s) => s.translation?.status === "APPROVED").length,
          chunkable: chunks.sentences.length,
          chunked: chunks.sentences.filter((s) => s.status === "APPROVED").length,
          unsure: chunks.sentences.reduce((n, s) => n + s.chunks.filter((c) => c.unsure).length, 0),
          usedLanguageModel: translations.usedLanguageModel,
        };
      })
    ),
  ]);
  const analysed = analysis.sentences.filter((s) => s.analysis?.status === "APPROVED");
  return {
    locales,
    started: progress.started,
    working: progress.step !== null,
    step: progress.step ? KIND_NAMES[progress.step.kind] : null,
    stepLocale: progress.step?.locale ?? null,
    startsAt: progress.startsAt,
    voiceOverAt: progress.voiceOverAt,
    sentences: analysis.sentences.length,
    analysed: analysed.length,
    unsure: analysed.filter((s) => s.analysis?.unsure).length,
    languages,
  };
}

/** The localization's draft, if it has one (locked: one change at a time). */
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
    const steps = stepsFor(draft.translationLocales).filter((s) => RANK[s.kind] === 2);
    await queueFirst(tx, steps, draft, null);
  });
}

/** "Try again": the work starts again with the first step that's missing (after the local AI was down, say). */
export async function prepareAgain(db: Database, actorUserId: string | null, localizationId: string) {
  return db.transaction(async (tx) => {
    const draft = await draftOf(tx, localizationId);
    if (!draft) throw conflict("There's no draft: start one first");
    if (draft.status !== "DRAFT") throw conflict("The draft is in review; a reviewer must return it first");
    if (await isPreparing(tx, draft)) throw conflict("The translations and grammar are still being made");
    if (!sentencesOfDoc(draft.richText as RichTextDocument).length) return false;
    await startFor(tx, draft, actorUserId);
    return true;
  });
}

/** Refuses to send a lesson on while its translation and grammar are still being made. */
export async function assertPrepared(tx: Tx, revision: Pick<RevisionModel, "id" | "siteId">) {
  if (await isPreparing(tx, revision)) {
    throw conflict("The translations and the grammar analysis are still being made: publish once they're done");
  }
}
