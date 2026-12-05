import { schema, type Database } from "@english/database";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { invalid } from "../../errors";
import type { RevisionModel } from "../../models";
import { enqueue, markSucceeded, type JobRow } from "../jobs/service";
import { analysedSentences, at, fits, type AnalysedSentence } from "./chunks";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
const { chunkTranslations: chunkRows, sentenceTranslations: translationRows } = schema;

/**
 * Chunk alignment (ADR 0037): each Analysis Mode chunk's piece of the sentence translation, found by the worker's chunk
 * aligner (a small multilingual model, not the language model). The piece is both the chunk's translation and its
 * chunk link, so one step does what "chunks" and "chunk links" did. Pieces the aligner wasn't sure of are marked
 * `unsure` ("worth a look"); a chunk nothing matched gets an empty piece.
 */
export const ALIGN_JOB = "translations.align";
export const prefix = (revisionId: string, locale: string) => `align:${revisionId}:${locale}:`;
const MAX_PIECE = 2000;

const places = (chunks: { start: number; end: number }[]) => chunks.map((c) => `${c.start}-${c.end}`).join(",");

/** Asks the worker to align the analysed, translated sentences that have no fitting chunk translation yet. */
export async function queueAlign(
  tx: Tx,
  revision: Pick<RevisionModel, "id" | "siteId" | "richText">,
  locale: string,
  actorUserId: string | null,
  delaySeconds?: number
) {
  const sentences = await analysedSentences(tx, revision);
  const translations = new Map(
    (
      await tx
        .select()
        .from(translationRows)
        .where(and(eq(translationRows.revisionId, revision.id), eq(translationRows.locale, locale)))
    ).map((t) => [at(t), t])
  );
  const chunks = new Map(
    (
      await tx
        .select()
        .from(chunkRows)
        .where(and(eq(chunkRows.revisionId, revision.id), eq(chunkRows.locale, locale)))
    ).map((r) => [at(r), r])
  );
  const missing = sentences.flatMap((s) => {
    const t = translations.get(at(s));
    if (!t || t.sourceText !== s.source) return []; // nothing to align with yet
    const row = chunks.get(at(s));
    return row && fits(row, s) ? [] : [{ s, translation: t.text }];
  });
  if (!missing.length) return null;
  return enqueue(tx, {
    siteId: revision.siteId,
    type: ALIGN_JOB,
    idempotencyKey: `${prefix(revision.id, locale)}${Date.now()}`,
    createdBy: actorUserId,
    maxAttempts: 2,
    delaySeconds,
    payload: {
      revisionId: revision.id,
      locale,
      sentences: missing.map(({ s, translation }) => ({
        blockId: s.blockId,
        start: s.start,
        source: s.source,
        translation,
        chunks: s.chunks.map((c) => ({ start: c.start, end: c.end })),
      })),
    },
  });
}

const result = z.strictObject({
  items: z
    .array(
      z.strictObject({
        blockId: z.string().max(200),
        start: z.number().int().min(0),
        texts: z.array(z.string().max(MAX_PIECE)).max(100),
        targets: z.array(z.tuple([z.number().int().min(0), z.number().int().min(1)]).nullable()).max(100),
        unsure: z.array(z.boolean()).max(100),
      })
    )
    .max(5000),
});

type Asked = {
  blockId: string;
  start: number;
  source: string;
  translation: string;
  chunks: { start: number; end: number }[];
};

/**
 * The worker's pieces: kept, approved as they come (ADR 0032), for sentences whose text, chunks and translation are
 * still the ones it was given. Each piece becomes the chunk's translation and its link in the sentence translation.
 */
export async function completeAlignJob(tx: Tx, job: JobRow, raw: unknown) {
  const parsed = result.safeParse(raw);
  if (!parsed.success) throw invalid("The job's result isn't valid");
  const payload = job.payloadJson as { revisionId: string; locale: string; sentences: Asked[] };
  const [revision] = await tx
    .select()
    .from(schema.resourceRevisions)
    .where(eq(schema.resourceRevisions.id, payload.revisionId));
  // Only a draft changes: a published version never does.
  if (!revision || revision.status !== "DRAFT") {
    await markSucceeded(tx, job, { stale: true });
    return true;
  }
  const asked = new Map(payload.sentences.map((s) => [at(s), s]));
  const now = new Map((await analysedSentences(tx, revision)).map((s) => [at(s), s]));
  const translations = new Map(
    (
      await tx
        .select()
        .from(translationRows)
        .where(and(eq(translationRows.revisionId, revision.id), eq(translationRows.locale, payload.locale)))
    ).map((t) => [at(t), t])
  );
  const existing = new Map(
    (
      await tx
        .select()
        .from(chunkRows)
        .where(and(eq(chunkRows.revisionId, revision.id), eq(chunkRows.locale, payload.locale)))
    ).map((r) => [at(r), r])
  );
  let aligned = 0;
  let unsure = 0;
  for (const item of parsed.data.items) {
    const question = asked.get(at(item));
    const sentence: AnalysedSentence | undefined = now.get(at(item));
    const translation = translations.get(at(item));
    // The sentence, its chunks or its translation changed meanwhile: these pieces were found for something else.
    if (!question || !sentence || !translation) continue;
    if (question.source !== sentence.source || places(question.chunks) !== places(sentence.chunks)) continue;
    if (translation.text !== question.translation || translation.sourceText !== sentence.source) continue;
    const n = sentence.chunks.length;
    if (item.texts.length !== n || item.targets.length !== n || item.unsure.length !== n) continue;
    const old = existing.get(at(item));
    // A chunk translation an editor approved that still fits is theirs: it stays.
    if (old && old.decidedBy && fits(old, sentence)) continue;
    if (old) await tx.delete(chunkRows).where(eq(chunkRows.id, old.id));
    const length = [...translation.text].length;
    await tx.insert(chunkRows).values({
      siteId: revision.siteId,
      revisionId: revision.id,
      locale: payload.locale,
      blockId: sentence.blockId,
      start: sentence.start,
      end: sentence.end,
      sourceText: sentence.source,
      chunks: sentence.chunks.map((c, i) => ({
        start: c.start,
        end: c.end,
        role: c.role,
        text: (item.texts[i] ?? "").replace(/\s+/g, " ").trim(),
        ...(item.unsure[i] ? { unsure: true } : {}),
      })),
      status: "APPROVED",
      decidedAt: new Date(),
    });
    const links = sentence.chunks.flatMap((c, i) => {
      const target = item.targets[i];
      return target && target[0] < target[1] && target[1] <= length
        ? [{ start: c.start, end: c.end, targetStart: target[0], targetEnd: target[1] }]
        : [];
    });
    await tx.update(translationRows).set({ chunkLinks: links }).where(eq(translationRows.id, translation.id));
    aligned++;
    unsure += item.unsure.filter(Boolean).length;
  }
  await markSucceeded(tx, job, { aligned, unsure });
  return true;
}
