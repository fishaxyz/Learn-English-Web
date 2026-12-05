import { schema, type Database } from "@english/database";
import { and, asc, desc, eq, inArray, like } from "drizzle-orm";
import { z } from "zod";
import { conflict, invalid, notFound } from "../../errors";
import type { RevisionModel } from "../../models";
import { one } from "../../rows";
import { audit } from "../audit";
import { enqueue, markSucceeded, type JobRow } from "../jobs/service";
import { isLooking, scriptHash } from "../lexicon/suggestions";
import { lockLocalization } from "../resources/editorial";
import type { RichTextDocument } from "../rich-text";
import { sentencesOfDoc } from "../translations/service";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
const { sentenceAnalyses: rows } = schema;
type SentencePart = schema.SentencePart;
type SentenceClause = schema.SentenceClause;

/**
 * Analysis Mode (ADR 0019): each sentence of a lesson split into its parts (Subject, Verb, Object, Complement,
 * Adverbial) and subordinate clauses (relative, adverbial, noun), coloured on the reading page when learners turn
 * Analysis Mode on. An editor presses "Draft the analysis": the worker drafts it from the grammar (spaCy, local and
 * free), marking doubtful sentences unsure. Editors correct and approve each sentence; learners see approved ones
 * only. Saving the script keeps the analysis of unchanged sentences and drafts the changed ones again.
 */
export const ANALYSE_JOB = "analysis.draft";
const MAX_PARTS = 80;
const MAX_CLAUSES = 20;

export const prefix = (revisionId: string) => `analysis:${revisionId}:`;
const at = (s: { blockId: string; start: number }) => `${s.blockId}:${s.start}`;

/** Asks the worker to analyse the sentences that have no analysis yet. */
export async function queueAnalysis(
  tx: Tx,
  revision: Pick<RevisionModel, "id" | "siteId" | "richText">,
  actorUserId: string | null,
  again = false,
  delaySeconds?: number
) {
  const doc = revision.richText as RichTextDocument;
  const have = await tx
    .select({ blockId: rows.blockId, start: rows.start, sourceText: rows.sourceText })
    .from(rows)
    .where(eq(rows.revisionId, revision.id));
  const done = new Set(have.map((h) => `${at(h)}:${h.sourceText}`));
  const missing = sentencesOfDoc(doc).filter((s) => !done.has(`${at(s)}:${s.source}`));
  if (!missing.length) return null;
  const key = `${prefix(revision.id)}${scriptHash(doc)}`;
  return enqueue(tx, {
    siteId: revision.siteId,
    type: ANALYSE_JOB,
    idempotencyKey: again ? `${key}:${Date.now()}` : key,
    createdBy: actorUserId,
    maxAttempts: 2,
    delaySeconds,
    payload: {
      revisionId: revision.id,
      sentences: missing.map((s) => ({ blockId: s.blockId, start: s.start, text: s.source })),
    },
  });
}

/** Whether this draft has an analysis (or one is being made): then a new script is analysed too. */
async function hasAnalysis(tx: Tx, siteId: string, revisionId: string) {
  const [row] = await tx.select({ id: rows.id }).from(rows).where(eq(rows.revisionId, revisionId)).limit(1);
  if (row) return true;
  const [job] = await tx
    .select({ id: schema.jobs.id })
    .from(schema.jobs)
    .where(and(eq(schema.jobs.siteId, siteId), like(schema.jobs.idempotencyKey, `${prefix(revisionId)}%`)))
    .limit(1);
  return !!job;
}

const shift = <T extends { start: number; end: number }>(spans: T[], by: number) =>
  spans.map((s) => ({ ...s, start: s.start + by, end: s.end + by }));

/**
 * After the script is saved: each sentence's analysis stays with it if the sentence is still there (moved with it),
 * or goes; the sentences left without one are analysed again, as drafts to check.
 */
export async function syncAnalyses(
  tx: Tx,
  revision: Pick<RevisionModel, "id" | "siteId">,
  doc: RichTextDocument,
  actorUserId: string | null,
  /** Queue the changed sentences' analysis now (a reading's waits for the Publish step: ADR 0033). */
  queue = true
) {
  if (!(await hasAnalysis(tx, revision.siteId, revision.id))) return;
  const sentences = sentencesOfDoc(doc);
  const existing = await tx.select().from(rows).where(eq(rows.revisionId, revision.id));
  const taken = new Set<string>();
  const kept: (typeof existing)[number][] = [];
  for (const row of existing) {
    const match = sentences
      .filter((s) => s.blockId === row.blockId && s.source === row.sourceText && !taken.has(at(s)))
      .sort((a, b) => Math.abs(a.start - row.start) - Math.abs(b.start - row.start))[0];
    if (!match) continue;
    taken.add(at(match));
    const by = match.start - row.start;
    kept.push({
      ...row,
      start: match.start,
      end: match.end,
      parts: shift(row.parts, by),
      clauses: shift(row.clauses, by),
    });
  }
  await tx.delete(rows).where(eq(rows.revisionId, revision.id));
  if (kept.length) await tx.insert(rows).values(kept);
  if (queue) await queueAnalysis(tx, { ...revision, richText: doc }, actorUserId);
}

/** A new draft starts with the published revision's analysis. */
export async function copyAnalyses(tx: Tx, fromRevisionId: string, toRevisionId: string) {
  const from = await tx.select().from(rows).where(eq(rows.revisionId, fromRevisionId));
  if (from.length) {
    await tx.insert(rows).values(from.map(({ id: _id, ...r }) => ({ ...r, revisionId: toRevisionId })));
  }
}

/** The draft's sentences, each with its analysis (if any), and the analysis job's state. */
export async function analysesFor(db: Database, revision: RevisionModel) {
  const [job] = await db
    .select()
    .from(schema.jobs)
    .where(and(eq(schema.jobs.siteId, revision.siteId), like(schema.jobs.idempotencyKey, `${prefix(revision.id)}%`)))
    .orderBy(desc(schema.jobs.createdAt))
    .limit(1);
  const state = !job
    ? ("IDLE" as const)
    : job.status === "SUCCEEDED"
      ? ("DONE" as const)
      : job.status === "FAILED" || job.status === "CANCELLED"
        ? ("FAILED" as const)
        : ("WORKING" as const);
  const have = await db.select().from(rows).where(eq(rows.revisionId, revision.id));
  const byPlace = new Map(have.map((h) => [at(h), h]));
  const sentences = sentencesOfDoc(revision.richText as RichTextDocument).map((s) => {
    const a = byPlace.get(at(s));
    return {
      ...s,
      analysis:
        a && a.sourceText === s.source
          ? {
              id: a.id,
              parts: a.parts,
              clauses: a.clauses,
              unsure: a.unsure,
              status: a.status as "DRAFT" | "APPROVED",
              autoApproved: a.status === "APPROVED" && !a.decidedBy,
            }
          : null,
    };
  });
  return { state, sentences };
}

/** What learners see: the approved analyses of a published revision. */
export async function approvedAnalyses(db: Database, revisionId: string) {
  return db
    .select({ blockId: rows.blockId, start: rows.start, end: rows.end, parts: rows.parts, clauses: rows.clauses })
    .from(rows)
    .where(and(eq(rows.revisionId, revisionId), eq(rows.status, "APPROVED")))
    .orderBy(asc(rows.blockId), asc(rows.start));
}

const span = { start: z.number().int().min(0), end: z.number().int().min(1) };
const part = z.strictObject({ role: z.enum(["S", "V", "O", "C", "A"]), ...span });
const clause = z.strictObject({
  kind: z.enum(["relative", "adverbial", "noun"]),
  role: z.enum(["S", "O", "C", "A"]).nullable(),
  ...span,
});
const analysis = { parts: z.array(part).max(MAX_PARTS), clauses: z.array(clause).max(MAX_CLAUSES) };

/** Parts inside their sentence and not overlapping; clauses inside it. Throws for an editor's mistake. */
function checked(sentence: { start: number; end: number }, parts: SentencePart[], clauses: SentenceClause[]) {
  const inside = (s: { start: number; end: number }) =>
    s.start >= sentence.start && s.end <= sentence.end && s.end > s.start;
  if (!parts.every(inside) || !clauses.every(inside)) throw invalid("A part or clause is outside its sentence");
  const sorted = [...parts].sort((a, b) => a.start - b.start);
  if (sorted.some((p, i) => i > 0 && p.start < (sorted[i - 1]?.end ?? 0))) throw invalid("Two parts overlap");
  return { parts: sorted, clauses: [...clauses].sort((a, b) => a.start - b.start || b.end - a.end) };
}

const result = z.strictObject({
  sentences: z
    .array(
      z.strictObject({
        blockId: z.string().max(200),
        start: z.number().int().min(0),
        ...analysis,
        unsure: z.boolean(),
      })
    )
    .max(5000),
});

/** The worker's analyses: kept as drafts for sentences that are still the ones it was asked about. */
export async function completeAnalyseJob(tx: Tx, job: JobRow, raw: unknown) {
  const parsed = result.safeParse(raw);
  if (!parsed.success) throw invalid("The job's result isn't valid");
  const payload = job.payloadJson as {
    revisionId: string;
    sentences: { blockId: string; start: number; text: string }[];
  };
  const [revision] = await tx
    .select()
    .from(schema.resourceRevisions)
    .where(eq(schema.resourceRevisions.id, payload.revisionId));
  if (!revision || revision.status !== "DRAFT") {
    await markSucceeded(tx, job, { stale: true });
    return true;
  }
  const asked = new Map(payload.sentences.map((s) => [at(s), s.text]));
  const now = new Map(sentencesOfDoc(revision.richText as RichTextDocument).map((s) => [at(s), s]));
  const values = parsed.data.sentences.flatMap((item) => {
    const sentence = now.get(at(item));
    if (!sentence || asked.get(at(item)) !== sentence.source) return [];
    try {
      const ok = checked(sentence, item.parts, item.clauses);
      return [
        {
          siteId: revision.siteId,
          revisionId: revision.id,
          blockId: sentence.blockId,
          start: sentence.start,
          end: sentence.end,
          sourceText: sentence.source,
          ...ok,
          unsure: item.unsure,
          // Approved as it comes (ADR 0032); unsure sentences are counted for editors to look at.
          status: "APPROVED",
          decidedAt: new Date(),
        },
      ];
    } catch {
      return []; // a draft that doesn't fit its sentence is dropped, never stored
    }
  });
  // A sentence that already has an analysis (an editor's, or approved) keeps it.
  for (let i = 0; i < values.length; i += 500) {
    await tx
      .insert(rows)
      .values(values.slice(i, i + 500))
      .onConflictDoNothing();
  }
  await markSucceeded(tx, job, { analysed: values.length });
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

/** "Draft the analysis" (or again): drafts the sentences without one. `redo` first drops unapproved ones. */
export async function draftAnalysis(db: Database, actorUserId: string | null, localizationId: string, redo: boolean) {
  return db.transaction(async (tx) => {
    const draft = await editableDraft(tx, localizationId);
    if (await isLooking(tx, draft.siteId, prefix(draft.id))) throw conflict("The analysis is already being drafted");
    if (!sentencesOfDoc(draft.richText as RichTextDocument).length) {
      throw invalid("Write the script first: there's nothing to analyse");
    }
    if (redo) await tx.delete(rows).where(and(eq(rows.revisionId, draft.id), eq(rows.status, "DRAFT")));
    const job = await queueAnalysis(tx, draft, actorUserId, true);
    if (!job) throw conflict("Every sentence already has an analysis");
    return true;
  });
}

export const analysisApproval = z.strictObject({ id: z.string().uuid(), ...analysis });
export type AnalysisApproval = z.infer<typeof analysisApproval>;

/** Editors approve sentences' analyses, with their corrections. Learners can't change anything. */
export async function approveAnalyses(
  db: Database,
  actorUserId: string | null,
  localizationId: string,
  items: AnalysisApproval[]
) {
  if (!items.length || items.length > 1000) throw invalid("Choose 1 to 1000 sentences");
  const parsed = z.array(analysisApproval).safeParse(items);
  if (!parsed.success) throw invalid("An analysis isn't valid");
  return db.transaction(async (tx) => {
    const draft = await editableDraft(tx, localizationId);
    const found = await tx
      .select()
      .from(rows)
      .where(
        and(
          eq(rows.revisionId, draft.id),
          inArray(
            rows.id,
            parsed.data.map((i) => i.id)
          )
        )
      );
    if (found.length !== parsed.data.length) throw notFound("Sentence analysis");
    const byId = new Map(found.map((f) => [f.id, f]));
    const now = new Date();
    for (const item of parsed.data) {
      const row = byId.get(item.id);
      if (!row) throw notFound("Sentence analysis");
      const ok = checked(row, item.parts, item.clauses);
      await tx
        .update(rows)
        .set({ ...ok, status: "APPROVED", decidedBy: actorUserId, decidedAt: now })
        .where(eq(rows.id, item.id));
    }
    await audit(tx, {
      siteId: draft.siteId,
      actorUserId,
      action: "analysis.approved",
      entityType: "revision",
      entityId: draft.id,
      data: { sentences: parsed.data.map((i) => i.id) },
    });
    return parsed.data.length;
  });
}
