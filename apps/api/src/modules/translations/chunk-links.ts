import { schema, type Database } from "@english/database";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { conflict, invalid } from "../../errors";
import type { RevisionModel } from "../../models";
import { one } from "../../rows";
import { enqueue, markSucceeded, type JobRow } from "../jobs/service";
import { isLooking } from "../lexicon/suggestions";
import { lockLocalization } from "../resources/editorial";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Database | Tx;
type ChunkLink = schema.ChunkLink;
const { sentenceTranslations: rows, sentenceAnalyses: analyses } = schema;

/**
 * Chunk links (ADR 0022): for each Analysis Mode chunk of a sentence, the piece of its translation that means it, so
 * that on the reading page hovering "For most of the Earth's history" lights up "Trong phần lớn lịch sử Trái Đất" in
 * the sentence translation beneath, and the other way round. The English chunks are the editor's (approved in
 * Analysis Mode); the local language model only picks each chunk's piece of the translation, and a piece is kept only
 * if it is really there. Links are drafted after translating, or when an editor asks; they follow the translation's
 * edits, and only links whose chunk is still an approved chunk are shown.
 */
export const CHUNK_LINK_JOB = "translations.chunklinks";
const LOCALES = ["vi", "fr", "de"] as const;

export const prefix = (revisionId: string, locale: string) => `chunklinks:${revisionId}:${locale}:`;
const at = (s: { blockId: string; start: number }) => `${s.blockId}:${s.start}`;
const length = (s: string) => [...s].length;
const span = (c: { start: number; end: number }) => `${c.start}-${c.end}`;

/** Each analysed sentence's approved chunks (from the sentence's start), by `blockId:start`, with its English. */
async function chunksByPlace(db: Db, revisionId: string) {
  const approved = await db
    .select()
    .from(analyses)
    .where(and(eq(analyses.revisionId, revisionId), eq(analyses.status, "APPROVED")));
  return new Map(
    approved.map((a) => [
      at(a),
      {
        source: a.sourceText,
        chunks: a.parts.map((p) => ({ start: p.start - a.start, end: p.end - a.start, role: p.role })),
      },
    ])
  );
}

/** The links still true for these chunks: each one's chunk is one of them. */
const current = (links: ChunkLink[], chunks: { start: number; end: number }[]) => {
  const spans = new Set(chunks.map(span));
  return links.filter((l) => spans.has(span(l)));
};

/** The links still true after an editor's edit: each link's translated words found again in the new text. */
export function relocate(oldText: string, newText: string, links: ChunkLink[]): ChunkLink[] {
  const oldChars = [...oldText];
  const newChars = [...newText];
  const taken: [number, number][] = [];
  return links.flatMap((link) => {
    const piece = oldChars.slice(link.targetStart, link.targetEnd);
    for (let i = 0; i + piece.length <= newChars.length; i++) {
      if (piece.some((c, k) => newChars[i + k] !== c)) continue;
      const end = i + piece.length;
      if (taken.some(([a, b]) => i < b && a < end)) continue;
      taken.push([i, end]);
      return [{ ...link, targetStart: i, targetEnd: end }];
    }
    return [];
  });
}

/**
 * Asks the worker to link the chunks of this language's translations: those of analysed sentences whose links are
 * missing or were made for other chunks (`redo`: all of them).
 */
export async function queueChunkLinks(
  tx: Tx,
  revision: Pick<RevisionModel, "id" | "siteId">,
  locale: string,
  actorUserId: string | null,
  redo = false,
  delaySeconds?: number
) {
  const chunks = await chunksByPlace(tx, revision.id);
  if (!chunks.size) return null;
  const have = await tx
    .select()
    .from(rows)
    .where(and(eq(rows.revisionId, revision.id), eq(rows.locale, locale)));
  const items = have.flatMap((r) => {
    const sentence = chunks.get(at(r));
    if (!sentence || sentence.source !== r.sourceText || !sentence.chunks.length) return [];
    const fits = r.chunkLinks.length > 0 && current(r.chunkLinks, sentence.chunks).length === r.chunkLinks.length;
    if (fits && !redo) return [];
    const chars = [...r.sourceText];
    return [
      {
        id: r.id,
        source: r.sourceText,
        text: r.text,
        chunks: sentence.chunks.map((c) => ({ ...c, source: chars.slice(c.start, c.end).join("") })),
      },
    ];
  });
  if (!items.length) return null;
  return enqueue(tx, {
    siteId: revision.siteId,
    type: CHUNK_LINK_JOB,
    idempotencyKey: `${prefix(revision.id, locale)}${Date.now()}`,
    createdBy: actorUserId,
    maxAttempts: 2,
    delaySeconds,
    payload: { revisionId: revision.id, locale, items },
  });
}

/** Whether this language's chunks are being linked (for the dashboard to wait). */
export const isLinking = (db: Db, revision: Pick<RevisionModel, "id" | "siteId">, locale: string) =>
  isLooking(db, revision.siteId, prefix(revision.id, locale));

/** How many of this language's translations of analysed sentences have no links (yet) for their chunks. */
export async function unlinkedCount(db: Db, revisionId: string, locale: string) {
  const chunks = await chunksByPlace(db, revisionId);
  const have = await db
    .select()
    .from(rows)
    .where(and(eq(rows.revisionId, revisionId), eq(rows.locale, locale)));
  return have.filter((r) => {
    const sentence = chunks.get(at(r));
    return sentence && sentence.source === r.sourceText && !current(r.chunkLinks, sentence.chunks).length;
  }).length;
}

/**
 * What learners get: each approved translation's links whose chunks are still approved chunks, each with its
 * chunk's part, so both pieces light up in that part's Analysis Mode colour.
 */
export async function publicChunkLinks<T extends { blockId: string; start: number; chunkLinks: ChunkLink[] }>(
  db: Database,
  revisionId: string,
  translations: T[]
) {
  const chunks = await chunksByPlace(db, revisionId);
  return translations.map((t) => {
    const here = chunks.get(at(t))?.chunks ?? [];
    const roles = new Map(here.map((c) => [span(c), c.role]));
    return {
      ...t,
      chunkLinks: current(t.chunkLinks, here).map((l) => ({ ...l, role: roles.get(span(l)) ?? null })),
    };
  });
}

const result = z.strictObject({
  ai: z.boolean(),
  items: z
    .array(
      z.strictObject({
        id: z.string().uuid(),
        links: z
          .array(
            z.strictObject({
              start: z.number().int().min(0),
              end: z.number().int().min(1),
              targetStart: z.number().int().min(0),
              targetEnd: z.number().int().min(1),
            })
          )
          .max(100),
      })
    )
    .max(2000),
});

/** The worker's links: kept for translations and chunks that are still the ones it was given, inside both. */
export async function completeChunkLinkJob(tx: Tx, job: JobRow, raw: unknown) {
  const parsed = result.safeParse(raw);
  if (!parsed.success) throw invalid("The job's result isn't valid");
  const payload = job.payloadJson as {
    revisionId: string;
    locale: string;
    items: { id: string; source: string; text: string; chunks: { start: number; end: number }[] }[];
  };
  const [revision] = await tx
    .select({ status: schema.resourceRevisions.status })
    .from(schema.resourceRevisions)
    .where(eq(schema.resourceRevisions.id, payload.revisionId));
  // Only a draft changes: a published version never does.
  if (revision?.status !== "DRAFT") {
    await markSucceeded(tx, job, { stale: true, ai: parsed.data.ai });
    return true;
  }
  const asked = new Map(payload.items.map((i) => [i.id, i]));
  const chunks = await chunksByPlace(tx, payload.revisionId);
  const have = await tx
    .select()
    .from(rows)
    .where(and(eq(rows.revisionId, payload.revisionId), eq(rows.locale, payload.locale)));
  const byId = new Map(have.map((r) => [r.id, r]));
  let linked = 0;
  for (const item of parsed.data.items) {
    const row = byId.get(item.id);
    const question = asked.get(item.id);
    const sentence = row ? chunks.get(at(row)) : undefined;
    // The translation, the sentence or its chunks changed meanwhile: these links were made for something else.
    if (!row || !question || !sentence || row.text !== question.text || row.sourceText !== question.source) continue;
    if (sentence.chunks.map(span).join() !== question.chunks.map(span).join()) continue;
    const spans = new Set(sentence.chunks.map(span));
    const textLength = length(row.text);
    const links = item.links
      .filter((l) => spans.has(span(l)) && l.targetEnd > l.targetStart && l.targetEnd <= textLength)
      .sort((a, b) => a.start - b.start);
    await tx.update(rows).set({ chunkLinks: links }).where(eq(rows.id, row.id));
    linked++;
  }
  await markSucceeded(tx, job, { linked, ai: parsed.data.ai });
  return true;
}

/** "Link chunks" (or again): drafts links for this language's analysed translations that need them. */
export async function linkTranslationChunks(
  db: Database,
  actorUserId: string | null,
  localizationId: string,
  locale: string,
  redo: boolean
) {
  if (!(LOCALES as readonly string[]).includes(locale)) throw invalid(`Translations are in ${LOCALES.join(", ")}`);
  return db.transaction(async (tx) => {
    const l = await lockLocalization(tx, localizationId);
    if (!l.draftRevisionId) throw conflict("There's no draft: start one first");
    const draft = one(
      await tx.select().from(schema.resourceRevisions).where(eq(schema.resourceRevisions.id, l.draftRevisionId))
    );
    if (draft.status !== "DRAFT") throw conflict("The draft is in review; a reviewer must return it first");
    if (await isLinking(tx, draft, locale)) throw conflict("The chunks are already being linked");
    const job = await queueChunkLinks(tx, draft, locale, actorUserId, redo);
    if (!job) {
      throw conflict(
        "Nothing to link: every translated, analysed sentence has its links (approve sentences in Analysis Mode and translate them first)"
      );
    }
    return true;
  });
}
