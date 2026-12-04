import { schema, type Database } from "@english/database";
import { isInText } from "@english/graphql/lexical-match";
import { and, desc, eq, like } from "drizzle-orm";
import { z } from "zod";
import { conflict, invalid } from "../../errors";
import type { RevisionModel } from "../../models";
import { audit } from "../audit";
import { enqueue, markSucceeded, type JobRow } from "../jobs/service";
import { isLooking, type SuggestionsState } from "../lexicon/suggestions";
import { blockTexts, type RichTextDocument } from "../rich-text";
import { TRANSLATION_LOCALES } from "../translations/service";
import { editableDraft, MAX_ITEMS } from "./service";
import { keyOf } from "./sheet";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
const { lexicalItems: rows } = schema;

/**
 * Lexical items suggested by the local AI (ADR 0031). An editor asks; the worker's language model reads the saved
 * script and suggests words, collocations, idioms and phrasal verbs worth learning that the lesson doesn't have
 * yet, each with a definition, a meaning in the chosen language, how it's used and its sentence from the text. Each
 * must really be in the script (the same matcher that highlights it). They join the lesson as AI drafts; an owner or
 * admin approves them like the sheet's items, or an editor removes them.
 */
export const LEXICON_JOB = "lexicon.suggest";
const MAX_SUGGESTED = 15;
const KINDS = ["KEYWORD", "COLLOCATION", "IDIOM", "PHRASAL_VERB"] as const;

const jobKey = (revisionId: string) => `lexicon:${revisionId}:`;

/** "Suggest with AI": a job for the draft's saved script. */
export async function suggestLexicalItems(
  db: Database,
  actorUserId: string | null,
  localizationId: string,
  language: string
) {
  if (!(TRANSLATION_LOCALES as readonly string[]).includes(language)) {
    throw invalid(`Meanings are in one of ${TRANSLATION_LOCALES.join(", ")}`);
  }
  return db.transaction(async (tx) => {
    const draft = await editableDraft(tx, localizationId);
    if (await isLooking(tx, draft.siteId, jobKey(draft.id))) {
      throw conflict("The AI is already looking for vocabulary in this script");
    }
    const blocks = [...blockTexts(draft.richText as RichTextDocument)]
      .filter(([, text]) => text.trim())
      .map(([blockId, text]) => ({ blockId, text }));
    if (
      blocks
        .map((b) => b.text)
        .join(" ")
        .split(/\s+/).length < 25
    ) {
      throw invalid("Save the script first: the AI needs at least a few sentences to read");
    }
    const existing = await tx.select({ text: rows.text }).from(rows).where(eq(rows.revisionId, draft.id));
    await enqueue(tx, {
      siteId: draft.siteId,
      type: LEXICON_JOB,
      idempotencyKey: `${jobKey(draft.id)}${Date.now()}`,
      createdBy: actorUserId,
      maxAttempts: 2,
      payload: {
        revisionId: draft.id,
        language,
        level: draft.cefrLevel ?? null,
        blocks,
        avoid: existing.map((e) => e.text).slice(0, MAX_ITEMS),
      },
    });
    return true;
  });
}

/** The latest run for this draft: working, done or failed (and whether the language model answered). */
export async function lexicalSuggestionsFor(
  db: Database,
  revision: Pick<RevisionModel, "id" | "siteId" | "status">
): Promise<{ state: SuggestionsState; usedLanguageModel: boolean | null }> {
  if (revision.status !== "DRAFT" && revision.status !== "IN_REVIEW") return { state: "IDLE", usedLanguageModel: null };
  const [job] = await db
    .select()
    .from(schema.jobs)
    .where(and(eq(schema.jobs.siteId, revision.siteId), like(schema.jobs.idempotencyKey, `${jobKey(revision.id)}%`)))
    .orderBy(desc(schema.jobs.createdAt))
    .limit(1);
  const state: SuggestionsState = !job
    ? "IDLE"
    : job.status === "SUCCEEDED"
      ? "DONE"
      : job.status === "FAILED" || job.status === "CANCELLED"
        ? "FAILED"
        : "WORKING";
  return { state, usedLanguageModel: ((job?.resultJson ?? {}) as { ai?: boolean }).ai ?? null };
}

const text = (max: number) =>
  z
    .string()
    .transform((s) => s.replace(/\s+/g, " ").trim())
    .pipe(z.string().max(max));
const suggestion = z.object({
  text: text(80).pipe(z.string().min(2)),
  kind: z.enum(KINDS),
  partOfSpeech: text(20).nullish(),
  definition: text(400).nullish(),
  meaning: text(200).nullish(),
  usage: text(200).nullish(),
  example: text(400).nullish(),
  synonyms: z.array(text(60)).max(5).nullish(),
});
const result = z.object({ ai: z.boolean(), items: z.array(z.unknown()).max(60) });

export async function completeLexiconJob(tx: Tx, job: JobRow, raw: unknown) {
  const parsed = result.safeParse(raw);
  if (!parsed.success) throw invalid("The job's result isn't valid");
  const payload = job.payloadJson as { revisionId: string; language: string };
  const [revision] = await tx
    .select()
    .from(schema.resourceRevisions)
    .where(eq(schema.resourceRevisions.id, payload.revisionId));
  if (!revision || revision.status !== "DRAFT") {
    await markSucceeded(tx, job, { stale: true, ai: parsed.data.ai });
    return true;
  }
  const blocks = [...blockTexts(revision.richText as RichTextDocument)].map(([blockId, t]) => ({ blockId, text: t }));
  const existing = await tx.select().from(rows).where(eq(rows.revisionId, revision.id));
  const keys = new Set(existing.map((r) => r.key));
  const keep: z.infer<typeof suggestion>[] = [];
  for (const candidate of parsed.data.items) {
    const s = suggestion.safeParse(candidate);
    if (!s.success || s.data.text.split(" ").length > 6) continue;
    const key = keyOf(s.data.text);
    // Only what's really in the script (and not in the lesson already): it's highlighted there once approved.
    if (keys.has(key) || !isInText(s.data.text, blocks)) continue;
    keys.add(key);
    keep.push(s.data);
    if (keep.length >= MAX_SUGGESTED || existing.length + keep.length >= MAX_ITEMS) break;
  }
  let position = existing.reduce((max, r) => Math.max(max, r.position), -1);
  if (keep.length) {
    await tx.insert(rows).values(
      keep.map((s) => ({
        siteId: revision.siteId,
        revisionId: revision.id,
        position: ++position,
        text: s.text,
        key: keyOf(s.text),
        kind: s.kind,
        partOfSpeech: s.partOfSpeech || null,
        definition: s.definition || null,
        usage: s.usage || null,
        examples: s.example ? [{ text: s.example, translations: {} }] : [],
        synonyms: (s.synonyms ?? []).filter(Boolean).map((t) => ({ text: t, note: null, translations: {} })),
        languages: s.meaning ? { [payload.language]: { meaning: s.meaning, definition: null, notes: [] } } : {},
        source: "AI",
        status: "DRAFT",
      }))
    );
    await audit(tx, {
      siteId: revision.siteId,
      actorUserId: job.createdBy,
      action: "lexical_items.suggested",
      entityType: "revision",
      entityId: revision.id,
      data: { added: keep.length },
    });
  }
  await markSucceeded(tx, job, {
    items: keep.length,
    dropped: parsed.data.items.length - keep.length,
    ai: parsed.data.ai,
  });
  return true;
}
