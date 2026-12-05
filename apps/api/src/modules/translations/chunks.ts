import { schema, type Database } from "@english/database";
import { and, asc, desc, eq, inArray, like } from "drizzle-orm";
import { z } from "zod";
import { conflict, invalid, notFound } from "../../errors";
import type { RevisionModel } from "../../models";
import { one } from "../../rows";
import { audit } from "../audit";
import { enqueue, markSucceeded, type JobRow } from "../jobs/service";
import { isLooking } from "../lexicon/suggestions";
import { lockLocalization } from "../resources/editorial";
import type { RichTextDocument } from "../rich-text";
import { sentencesOfDoc } from "./service";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Database | Tx;
const { chunkTranslations: rows, sentenceAnalyses: analyses } = schema;
type Role = schema.ChunkTranslation["role"];

/**
 * Chunk-by-chunk translations (ADR 0021). A sentence whose Analysis Mode chunks are approved (ADR 0019) gets each
 * chunk translated on its own, for the reading page's "Chunk by chunk" display: each chunk's translation sits beneath
 * it, so learners see exactly which words mean what. The local language model drafts them (it sees the whole sentence,
 * and its sentence translation when there is one); editors check and approve them. They belong to the chunks they were
 * made from: if the sentence or its chunks change, they're drafted again.
 */
export const CHUNK_JOB = "translations.chunks";
/** The languages chunk translations are made in: those of the sentence translations (ADR 0034). */
export const CHUNK_LOCALES = ["vi", "fr", "de"] as const;
const MAX_TEXT = 400;

export const prefix = (revisionId: string, locale: string) => `chunks:${revisionId}:${locale}:`;
export const at = (s: { blockId: string; start: number }) => `${s.blockId}:${s.start}`;

function checkLocale(locale: string) {
  if (!(CHUNK_LOCALES as readonly string[]).includes(locale)) {
    throw invalid(`Chunk translations are in ${CHUNK_LOCALES.join(", ")} for now`);
  }
}

type Chunk = { start: number; end: number; role: Role; source: string };
export type AnalysedSentence = { blockId: string; start: number; end: number; source: string; chunks: Chunk[] };

/** The places and roles of a sentence's chunks, to tell whether a translation was made from these chunks. */
export const shape = (chunks: { start: number; end: number; role: Role }[]) =>
  chunks.map((c) => `${c.start}-${c.end}-${c.role}`).join(",");

/**
 * The draft's sentences that have an approved analysis, each with its chunks (Analysis Mode parts, now from the
 * sentence's start) and their English text.
 */
export async function analysedSentences(db: Db, revision: Pick<RevisionModel, "id" | "richText">) {
  const approved = await db
    .select()
    .from(analyses)
    .where(and(eq(analyses.revisionId, revision.id), eq(analyses.status, "APPROVED")));
  const byPlace = new Map(approved.map((a) => [at(a), a]));
  const out: AnalysedSentence[] = [];
  for (const s of sentencesOfDoc(revision.richText as RichTextDocument)) {
    const a = byPlace.get(at(s));
    if (!a || a.sourceText !== s.source || !a.parts.length) continue;
    const chars = [...s.source];
    out.push({
      ...s,
      chunks: a.parts.map((p) => {
        const start = p.start - s.start;
        const end = p.end - s.start;
        return { start, end, role: p.role, source: chars.slice(start, end).join("") };
      }),
    });
  }
  return out;
}

/** A row still fits its sentence: the same English, the same chunks. */
export const fits = (row: typeof rows.$inferSelect, sentence: AnalysedSentence) =>
  row.sourceText === sentence.source && shape(row.chunks) === shape(sentence.chunks);

/** Asks the worker to translate the chunks of the analysed sentences that have no fitting translation yet. */
export async function queueChunks(
  tx: Tx,
  revision: Pick<RevisionModel, "id" | "siteId" | "richText">,
  locale: string,
  actorUserId: string | null,
  delaySeconds?: number
) {
  const sentences = await analysedSentences(tx, revision);
  const have = await tx
    .select()
    .from(rows)
    .where(and(eq(rows.revisionId, revision.id), eq(rows.locale, locale)));
  const byPlace = new Map(have.map((r) => [at(r), r]));
  const missing = sentences.filter((s) => {
    const row = byPlace.get(at(s));
    return !row || !fits(row, s);
  });
  if (!missing.length) return null;
  // The sentence translations, when there are any, help the model choose words that agree with them.
  const translated = await tx
    .select({
      blockId: schema.sentenceTranslations.blockId,
      start: schema.sentenceTranslations.start,
      text: schema.sentenceTranslations.text,
      sourceText: schema.sentenceTranslations.sourceText,
    })
    .from(schema.sentenceTranslations)
    .where(
      and(eq(schema.sentenceTranslations.revisionId, revision.id), eq(schema.sentenceTranslations.locale, locale))
    );
  const translationAt = new Map(translated.map((t) => [at(t), t]));
  return enqueue(tx, {
    siteId: revision.siteId,
    type: CHUNK_JOB,
    idempotencyKey: `${prefix(revision.id, locale)}${Date.now()}`,
    createdBy: actorUserId,
    maxAttempts: 2,
    delaySeconds,
    payload: {
      revisionId: revision.id,
      locale,
      sentences: missing.map((s) => {
        const t = translationAt.get(at(s));
        return {
          blockId: s.blockId,
          start: s.start,
          text: s.source,
          translation: t && t.sourceText === s.source ? t.text : null,
          chunks: s.chunks,
        };
      }),
    },
  });
}

/**
 * After the script is saved: a sentence's chunk translations stay with it if it's still there (moved with it), or go.
 * Chunks are counted from the sentence's start, so nothing inside needs moving.
 */
export async function syncChunkTranslations(tx: Tx, revision: Pick<RevisionModel, "id">, doc: RichTextDocument) {
  const existing = await tx.select().from(rows).where(eq(rows.revisionId, revision.id));
  if (!existing.length) return;
  const sentences = sentencesOfDoc(doc);
  const kept: (typeof existing)[number][] = [];
  const taken = new Set<string>();
  for (const row of existing) {
    const match = sentences
      .filter((s) => s.blockId === row.blockId && s.source === row.sourceText && !taken.has(`${row.locale}:${at(s)}`))
      .sort((a, b) => Math.abs(a.start - row.start) - Math.abs(b.start - row.start))[0];
    if (!match) continue;
    taken.add(`${row.locale}:${at(match)}`);
    kept.push({ ...row, start: match.start, end: match.end });
  }
  await tx.delete(rows).where(eq(rows.revisionId, revision.id));
  if (kept.length) await tx.insert(rows).values(kept);
}

/** A new draft starts with the published revision's chunk translations. */
export async function copyChunkTranslations(tx: Tx, fromRevisionId: string, toRevisionId: string) {
  const from = await tx.select().from(rows).where(eq(rows.revisionId, fromRevisionId));
  if (from.length) {
    await tx.insert(rows).values(from.map(({ id: _id, ...r }) => ({ ...r, revisionId: toRevisionId })));
  }
}

/**
 * For editors: the draft's analysed sentences, each with its chunks and their translations (when they fit), how many
 * sentences still need an analysis first, and the job's state.
 */
export async function chunkTranslationsFor(db: Database, revision: RevisionModel, locale: string) {
  checkLocale(locale);
  const [job] = await db
    .select()
    .from(schema.jobs)
    .where(
      and(eq(schema.jobs.siteId, revision.siteId), like(schema.jobs.idempotencyKey, `${prefix(revision.id, locale)}%`))
    )
    .orderBy(desc(schema.jobs.createdAt))
    .limit(1);
  const state = !job
    ? ("IDLE" as const)
    : job.status === "SUCCEEDED"
      ? ("DONE" as const)
      : job.status === "FAILED" || job.status === "CANCELLED"
        ? ("FAILED" as const)
        : ("WORKING" as const);
  const sentences = await analysedSentences(db, revision);
  const have = await db
    .select()
    .from(rows)
    .where(and(eq(rows.revisionId, revision.id), eq(rows.locale, locale)));
  const byPlace = new Map(have.map((r) => [at(r), r]));
  const all = sentencesOfDoc(revision.richText as RichTextDocument).length;
  return {
    locale,
    state,
    usedLanguageModel: ((job?.resultJson ?? {}) as { ai?: boolean }).ai ?? null,
    unanalysed: all - sentences.length,
    sentences: sentences.map((s) => {
      const row = byPlace.get(at(s));
      const ok = row && fits(row, s) ? row : null;
      return {
        blockId: s.blockId,
        start: s.start,
        end: s.end,
        source: s.source,
        translationId: ok?.id ?? null,
        status: (ok?.status as "DRAFT" | "APPROVED" | undefined) ?? null,
        autoApproved: ok?.status === "APPROVED" && !ok.decidedBy,
        chunks: s.chunks.map((c, i) => ({ ...c, text: ok?.chunks[i]?.text ?? null, unsure: !!ok?.chunks[i]?.unsure })),
      };
    }),
  };
}

/**
 * What learners see: approved chunk translations of a published revision, only where they still fit the sentence's
 * approved analysis.
 */
export async function approvedChunkTranslations(db: Database, revision: Pick<RevisionModel, "id" | "richText">) {
  const sentences = new Map((await analysedSentences(db, revision)).map((s) => [at(s), s]));
  const approved = await db
    .select()
    .from(rows)
    .where(and(eq(rows.revisionId, revision.id), eq(rows.status, "APPROVED")))
    .orderBy(asc(rows.blockId), asc(rows.start));
  return approved.flatMap((r) => {
    const s = sentences.get(at(r));
    return s && fits(r, s)
      ? [{ locale: r.locale, blockId: r.blockId, start: r.start, end: r.end, chunks: r.chunks }]
      : [];
  });
}

const result = z.strictObject({
  ai: z.boolean(),
  items: z
    .array(
      z.strictObject({
        blockId: z.string().max(200),
        start: z.number().int().min(0),
        texts: z.array(z.string().max(2000)).max(100),
      })
    )
    .max(5000),
});

/** The worker's chunk translations: kept as drafts for sentences whose text and chunks are still the ones it was given. */
export async function completeChunkJob(tx: Tx, job: JobRow, raw: unknown) {
  const parsed = result.safeParse(raw);
  if (!parsed.success) throw invalid("The job's result isn't valid");
  const payload = job.payloadJson as {
    revisionId: string;
    locale: string;
    sentences: { blockId: string; start: number; text: string; chunks: { start: number; end: number; role: Role }[] }[];
  };
  const [revision] = await tx
    .select()
    .from(schema.resourceRevisions)
    .where(eq(schema.resourceRevisions.id, payload.revisionId));
  // Only a draft changes: a published version never does.
  if (!revision || revision.status !== "DRAFT") {
    await markSucceeded(tx, job, { stale: true, ai: parsed.data.ai });
    return true;
  }
  const asked = new Map(payload.sentences.map((s) => [at(s), s]));
  const now = new Map((await analysedSentences(tx, revision)).map((s) => [at(s), s]));
  const have = await tx
    .select()
    .from(rows)
    .where(and(eq(rows.revisionId, revision.id), eq(rows.locale, payload.locale)));
  const existing = new Map(have.map((r) => [at(r), r]));
  let saved = 0;
  for (const item of parsed.data.items) {
    const question = asked.get(at(item));
    const sentence = now.get(at(item));
    // The sentence or its chunks changed meanwhile: these translations were made for something else.
    if (!question || !sentence || question.text !== sentence.source) continue;
    if (shape(question.chunks) !== shape(sentence.chunks)) continue;
    const texts = item.texts.map((t) => t.replace(/\s+/g, " ").trim());
    if (texts.length !== sentence.chunks.length || texts.some((t) => !t || t.length > MAX_TEXT)) continue;
    const old = existing.get(at(item));
    // An approved translation that still fits is the editor's: it stays.
    if (old && old.status === "APPROVED" && fits(old, sentence)) continue;
    if (old) await tx.delete(rows).where(eq(rows.id, old.id));
    await tx.insert(rows).values({
      siteId: revision.siteId,
      revisionId: revision.id,
      locale: payload.locale,
      blockId: sentence.blockId,
      start: sentence.start,
      end: sentence.end,
      sourceText: sentence.source,
      chunks: sentence.chunks.map((c, i) => ({ start: c.start, end: c.end, role: c.role, text: texts[i] ?? "" })),
      // Approved as it comes (ADR 0032): editors can still edit and approve it again.
      status: "APPROVED",
      decidedAt: new Date(),
    });
    saved++;
  }
  await markSucceeded(tx, job, { translated: saved, ai: parsed.data.ai });
  return true;
}

async function editableDraft(tx: Tx, localizationId: string) {
  const l = await lockLocalization(tx, localizationId);
  if (!l.draftRevisionId) throw conflict("There's no draft: start one first");
  const draft = one(
    await tx.select().from(schema.resourceRevisions).where(eq(schema.resourceRevisions.id, l.draftRevisionId))
  );
  if (draft.status !== "DRAFT") throw conflict("The draft is in review; a reviewer must return it first");
  return draft;
}

/** "Translate chunks" (or again): drafts the analysed sentences without fitting ones. `redo` drops unapproved first. */
export async function draftChunkTranslations(
  db: Database,
  actorUserId: string | null,
  localizationId: string,
  locale: string,
  redo: boolean
) {
  checkLocale(locale);
  return db.transaction(async (tx) => {
    const draft = await editableDraft(tx, localizationId);
    if (await isLooking(tx, draft.siteId, prefix(draft.id, locale))) {
      throw conflict("The chunks are already being translated");
    }
    if (!(await analysedSentences(tx, draft)).length) {
      throw invalid("Approve some sentences in Analysis Mode first: their chunks are what's translated");
    }
    if (redo) {
      await tx
        .delete(rows)
        .where(and(eq(rows.revisionId, draft.id), eq(rows.locale, locale), eq(rows.status, "DRAFT")));
    }
    const job = await queueChunks(tx, draft, locale, actorUserId);
    if (!job) throw conflict("Every analysed sentence already has its chunks translated");
    return true;
  });
}

/** Editors approve sentences' chunk translations, with their edits (one text per chunk, in order). */
export async function approveChunkTranslations(
  db: Database,
  actorUserId: string | null,
  localizationId: string,
  locale: string,
  items: { id: string; texts: string[] }[]
) {
  checkLocale(locale);
  if (!items.length || items.length > 1000) throw invalid("Choose 1 to 1000 sentences");
  const clean = items.map((i) => ({ id: i.id, texts: i.texts.map((t) => t.replace(/\s+/g, " ").trim()) }));
  if (clean.some((i) => i.texts.some((t) => !t))) throw invalid("A chunk's translation can't be empty");
  if (clean.some((i) => i.texts.some((t) => t.length > MAX_TEXT))) {
    throw invalid(`A chunk's translation can be up to ${MAX_TEXT} characters`);
  }
  return db.transaction(async (tx) => {
    const draft = await editableDraft(tx, localizationId);
    const found = await tx
      .select()
      .from(rows)
      .where(
        and(
          eq(rows.revisionId, draft.id),
          eq(rows.locale, locale),
          inArray(
            rows.id,
            clean.map((i) => i.id)
          )
        )
      );
    if (found.length !== clean.length) throw notFound("Chunk translation");
    const byId = new Map(found.map((f) => [f.id, f]));
    const now = new Date();
    for (const item of clean) {
      const row = byId.get(item.id);
      if (!row) throw notFound("Chunk translation");
      if (item.texts.length !== row.chunks.length) throw invalid("Give one translation for each chunk");
      await tx
        .update(rows)
        .set({
          chunks: row.chunks.map((c, i) => ({ ...c, text: item.texts[i] ?? c.text })),
          status: "APPROVED",
          decidedBy: actorUserId,
          decidedAt: now,
        })
        .where(eq(rows.id, item.id));
    }
    await audit(tx, {
      siteId: draft.siteId,
      actorUserId,
      action: "chunk_translations.approved",
      entityType: "revision",
      entityId: draft.id,
      data: { locale, sentences: clean.map((i) => i.id) },
    });
    return clean.length;
  });
}
