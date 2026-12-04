import { schema, type Database } from "@english/database";
import { and, eq, inArray, like, or } from "drizzle-orm";
import { conflict } from "../../errors";
import type { RevisionModel } from "../../models";
import { one } from "../../rows";
import { analysesFor, prefix as analysisPrefix, queueAnalysis } from "../analysis/service";
import { lockLocalization } from "../resources/editorial";
import type { RichTextDocument } from "../rich-text";
import { prefix as linkPrefix, queueChunkLinks } from "./chunk-links";
import { chunkTranslationsFor, prefix as chunkPrefix, queueChunks } from "./chunks";
import { prefix as translatePrefix, queueTranslation, sentencesOfDoc, translationsFor } from "./service";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Database | Tx;
type Revision = Pick<RevisionModel, "id" | "siteId" | "richText">;

/**
 * Translation and grammar, made automatically (ADR 0032). Saving the script starts the Vietnamese sentence
 * translation (the local language model) and Analysis Mode (spaCy); once they're done come the chunk-by-chunk
 * translations and the chunk links. Every result is approved as it comes; editors can still edit any of it.
 * Only sentences without one are done, so a script change redoes just what changed. Publishing waits while any of
 * it is still being made.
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

const prefixes = (revisionId: string) => [
  translatePrefix(revisionId, AUTO_LOCALE),
  analysisPrefix(revisionId),
  chunkPrefix(revisionId, AUTO_LOCALE),
  linkPrefix(revisionId, AUTO_LOCALE),
];

/** Whether one of these jobs is queued or running for the revision. */
async function busy(db: Db, siteId: string, keys: string[]) {
  const [job] = await db
    .select({ id: schema.jobs.id })
    .from(schema.jobs)
    .where(
      and(
        eq(schema.jobs.siteId, siteId),
        or(...keys.map((k) => like(schema.jobs.idempotencyKey, `${k}%`))),
        inArray(schema.jobs.status, ["QUEUED", "RUNNING"])
      )
    )
    .limit(1);
  return Boolean(job);
}

/** Whether any of the translation and grammar work is still being made for this revision. */
export const isPreparing = (db: Db, revision: Pick<RevisionModel, "id" | "siteId">) =>
  busy(db, revision.siteId, prefixes(revision.id));

/** Chunk translations for analysed sentences that have none (unless they're already being made). */
async function queueChunksIfIdle(tx: Tx, revision: Revision, actorUserId: string | null) {
  if (await busy(tx, revision.siteId, [chunkPrefix(revision.id, AUTO_LOCALE)])) return;
  await queueChunks(tx, revision, AUTO_LOCALE, actorUserId);
}

/** Chunk links for translations of analysed sentences that have none (unless they're already being made). */
async function queueLinksIfIdle(tx: Tx, revision: Revision, actorUserId: string | null) {
  if (await busy(tx, revision.siteId, [linkPrefix(revision.id, AUTO_LOCALE)])) return;
  await queueChunkLinks(tx, revision, AUTO_LOCALE, actorUserId);
}

/**
 * After the script is saved (or a lesson is created, or a new draft started): the sentences without a translation
 * or an analysis get one. When nothing is missing there, the chunk work catches up instead.
 */
export async function prepareScript(tx: Tx, revision: Revision, actorUserId: string | null, again = false) {
  if (!automatic && !again) return;
  if (!sentencesOfDoc(revision.richText as RichTextDocument).length) return;
  const translating = await queueTranslation(tx, revision, AUTO_LOCALE, actorUserId, again);
  const analysing = await queueAnalysis(tx, revision, actorUserId, again);
  if (!analysing && !translating) await queueChunksIfIdle(tx, revision, actorUserId);
  if (!translating && !analysing) await queueLinksIfIdle(tx, revision, actorUserId);
}

/**
 * After a translation or analysis job is done: the next steps. Chunks wait for the sentence translation when one is
 * coming (it helps the model choose agreeing words); links need both a translation and the chunks.
 */
export async function prepareNext(tx: Tx, revisionId: string, finished: "translate" | "analysis") {
  const [revision] = await tx
    .select()
    .from(schema.resourceRevisions)
    .where(eq(schema.resourceRevisions.id, revisionId));
  if (!revision || revision.status !== "DRAFT") return;
  // New translations get their chunk links in any case (ADR 0022); the rest is the automatic part.
  if (!automatic) {
    if (finished === "translate") await queueLinksIfIdle(tx, revision, null);
    return;
  }
  const translating = await busy(tx, revision.siteId, [translatePrefix(revision.id, AUTO_LOCALE)]);
  if (finished === "translate" || !translating) await queueChunksIfIdle(tx, revision, null);
  await queueLinksIfIdle(tx, revision, null);
}

/** For the Publish step: how far the translation and grammar work has got. */
export async function preparationOf(db: Database, revision: RevisionModel) {
  const [translations, analysis, chunks, working] = await Promise.all([
    translationsFor(db, revision, AUTO_LOCALE),
    analysesFor(db, revision),
    chunkTranslationsFor(db, revision, AUTO_LOCALE),
    isPreparing(db, revision),
  ]);
  const analysed = analysis.sentences.filter((s) => s.analysis?.status === "APPROVED");
  return {
    locale: AUTO_LOCALE,
    working,
    sentences: translations.sentences.length,
    translated: translations.sentences.filter((s) => s.translation?.status === "APPROVED").length,
    analysed: analysed.length,
    unsure: analysed.filter((s) => s.analysis?.unsure).length,
    chunkable: chunks.sentences.length,
    chunked: chunks.sentences.filter((s) => s.status === "APPROVED").length,
    usedLanguageModel: translations.usedLanguageModel,
  };
}

/** After an editor corrects sentences in Analysis Mode: their chunk translations and links are made again. */
export async function prepareChunks(db: Database, localizationId: string) {
  if (!automatic) return;
  await db.transaction(async (tx) => {
    const l = await lockLocalization(tx, localizationId);
    if (!l.draftRevisionId) return;
    const draft = one(
      await tx.select().from(schema.resourceRevisions).where(eq(schema.resourceRevisions.id, l.draftRevisionId))
    );
    if (draft.status !== "DRAFT") return;
    await queueChunksIfIdle(tx, draft, null);
    await queueLinksIfIdle(tx, draft, null);
  });
}

/** "Try again": queues whatever is still missing (after the local AI was down, say). */
export async function prepareAgain(db: Database, actorUserId: string | null, localizationId: string) {
  return db.transaction(async (tx) => {
    const l = await lockLocalization(tx, localizationId);
    if (!l.draftRevisionId) throw conflict("There's no draft: start one first");
    const draft = one(
      await tx.select().from(schema.resourceRevisions).where(eq(schema.resourceRevisions.id, l.draftRevisionId))
    );
    if (draft.status !== "DRAFT") throw conflict("The draft is in review; a reviewer must return it first");
    if (await isPreparing(tx, draft)) throw conflict("The translation and grammar are still being made");
    await prepareScript(tx, draft, actorUserId, true);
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
