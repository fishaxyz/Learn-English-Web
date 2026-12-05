import { schema, type Database } from "@english/database";
import { prepareScript } from "../translations/prepare";
import { and, desc, eq, like, ne } from "drizzle-orm";
import { z } from "zod";
import { conflict, invalid, notFound } from "../../errors";
import type { RevisionModel } from "../../models";
import { one } from "../../rows";
import { queueQuestionSuggestions } from "../assessment/suggestions";
import { audit } from "../audit";
import { enqueue, markSucceeded, type JobRow } from "../jobs/service";
import { isLooking, queueSuggestions } from "../lexicon/suggestions";
import { createResource, writeAnnotations } from "../resources/editorial";
import { parseRichText, plainTextOf, type RichTextDocument } from "../rich-text";
import { refersToExam } from "../writing/exam";

/**
 * Auto Create Lesson (ADR 0029). An admin gives a topic, a level, a length and a style; a reading lesson is made at
 * once (a draft titled "✨ AI is writing…"), and the worker's local language model writes its title, summary and
 * passage in the background (`lessons.write`). When the passage arrives it becomes the draft's script, the web
 * address follows the title, and the lesson's usual helpers start on it: question and vocabulary suggestions, then
 * Analysis Mode and the chosen translations, one step at a time (ADR 0033, 0034). Everything arrives as drafts for an editor to check, as for a lesson
 * written by hand; the voice-over stays manual (it uses ElevenLabs credits) and nothing is published by the AI.
 * The manual "New lesson" page is unchanged.
 */
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
const { resourceRevisions: rev, resourceLocalizations: loc } = schema;

export const WRITE_JOB = "lessons.write";
export const AUTO_LEVELS = ["A2", "B1", "B2", "C1"] as const;
export const AUTO_LENGTHS = [400, 600, 800] as const;
const MAX_TOPIC = 80;
const PLACEHOLDER = "✨ AI is writing: ";
const prefix = (revisionId: string) => `lesson-write:${revisionId}:`;

const tidy = (s: string) => s.replace(/\s+/g, " ").trim();

/** Lower-case words joined by "-", like the New lesson page makes them. */
export const slugify = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");

export type AutoLessonInput = {
  siteId: string;
  topic?: string | null;
  level: string;
  words: number;
  examStyle: boolean;
};

const randomTail = () => Math.random().toString(36).slice(2, 7);

/** Makes the draft lesson now and queues its writing; returns the lesson's id (its editor opens at once). */
export async function autoCreateLesson(db: Database, actorUserId: string, input: AutoLessonInput) {
  if (!(AUTO_LEVELS as readonly string[]).includes(input.level)) throw invalid("Choose A2, B1, B2 or C1");
  if (!(AUTO_LENGTHS as readonly number[]).includes(input.words)) throw invalid("Choose about 400, 600 or 800 words");
  const topic = tidy(input.topic ?? "");
  if (topic.length > MAX_TOPIC) throw invalid(`A topic can be up to ${MAX_TOPIC} characters`);
  if (refersToExam(topic)) throw invalid("Keep the topic our own: no real exam names (such as IELTS)");
  const [site] = await db.select().from(schema.sites).where(eq(schema.sites.id, input.siteId));
  if (!site) throw notFound("Site");
  const resource = await createResource(db, actorUserId, {
    siteId: input.siteId,
    kind: "READING",
    locale: site.defaultLocale,
    slug: `ai-${slugify(topic || "reading") || "reading"}-${randomTail()}`,
    title: `${PLACEHOLDER}${topic || "a reading"}`.slice(0, 200),
    cefrLevel: input.level as RevisionModel["cefrLevel"],
  });
  await db.transaction(async (tx) => {
    const l = one(await tx.select().from(loc).where(eq(loc.resourceId, resource.id)));
    // The site's other reading titles, so the model writes about something else.
    const recent = await tx
      .select({ title: rev.title })
      .from(rev)
      .innerJoin(loc, eq(loc.draftRevisionId, rev.id))
      .where(and(eq(rev.siteId, input.siteId), ne(rev.id, l.draftRevisionId ?? "")))
      .orderBy(desc(rev.createdAt))
      .limit(30);
    await enqueue(tx, {
      siteId: input.siteId,
      type: WRITE_JOB,
      idempotencyKey: `${prefix(l.draftRevisionId ?? "")}${Date.now()}`,
      createdBy: actorUserId,
      maxAttempts: 2,
      payload: {
        revisionId: l.draftRevisionId,
        topic: topic || null,
        level: input.level,
        words: input.words,
        examStyle: input.examStyle,
        avoid: recent.map((r) => r.title).filter((t) => !t.startsWith(PLACEHOLDER)),
      },
    });
    await audit(tx, {
      siteId: input.siteId,
      actorUserId,
      action: "lesson.auto_requested",
      entityType: "resource",
      entityId: resource.id,
      data: { level: input.level, words: input.words, examStyle: input.examStyle },
    });
  });
  return resource.id;
}

type State = "IDLE" | "WORKING" | "DONE" | "FAILED";

/** Where the AI writing of this draft stands (IDLE for lessons written by hand). */
export async function autoWriteState(db: Database, revision: Pick<RevisionModel, "id" | "siteId">): Promise<State> {
  const [job] = await db
    .select({ status: schema.jobs.status })
    .from(schema.jobs)
    .where(and(eq(schema.jobs.siteId, revision.siteId), like(schema.jobs.idempotencyKey, `${prefix(revision.id)}%`)))
    .orderBy(desc(schema.jobs.createdAt))
    .limit(1);
  if (!job) return "IDLE";
  if (job.status === "SUCCEEDED") return "DONE";
  return job.status === "FAILED" || job.status === "CANCELLED" ? "FAILED" : "WORKING";
}

/** "Try again" after the writing failed: the same request, while the script is still empty. */
export async function autoWriteAgain(db: Database, actorUserId: string, localizationId: string) {
  return db.transaction(async (tx) => {
    const [l] = await tx.select().from(loc).where(eq(loc.id, localizationId));
    if (!l?.draftRevisionId) throw notFound("Draft");
    const draft = one(await tx.select().from(rev).where(eq(rev.id, l.draftRevisionId)));
    if (draft.plainText.trim()) throw conflict("This lesson already has a script");
    if (await isLooking(tx, draft.siteId, prefix(draft.id))) throw conflict("The AI is already writing this lesson");
    const [last] = await tx
      .select({ payload: schema.jobs.payloadJson })
      .from(schema.jobs)
      .where(and(eq(schema.jobs.siteId, draft.siteId), like(schema.jobs.idempotencyKey, `${prefix(draft.id)}%`)))
      .orderBy(desc(schema.jobs.createdAt))
      .limit(1);
    if (!last) throw conflict("This lesson wasn't made with Auto Create");
    await enqueue(tx, {
      siteId: draft.siteId,
      type: WRITE_JOB,
      idempotencyKey: `${prefix(draft.id)}${Date.now()}`,
      createdBy: actorUserId,
      maxAttempts: 2,
      payload: last.payload as object,
    });
    return true;
  });
}

const written = z.object({
  ai: z.boolean(),
  title: z.string().max(400),
  summary: z.string().max(2000),
  paragraphs: z.array(z.string().max(4000)).max(20),
});

/** The web address follows the written title (the first free one), unless someone already changed it. */
async function slugFromTitle(tx: Tx, l: typeof loc.$inferSelect, title: string) {
  if (!l.slug.startsWith("ai-")) return;
  const base = slugify(title);
  if (!base) return;
  for (let n = 1; n <= 9; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    const [taken] = await tx
      .select({ id: loc.id })
      .from(loc)
      .where(and(eq(loc.siteId, l.siteId), eq(loc.slug, slug)));
    if (!taken) {
      await tx.update(loc).set({ slug }).where(eq(loc.id, l.id));
      return;
    }
  }
}

/**
 * The written lesson becomes the draft's script, unless the draft has changed meanwhile (published, in review, or
 * someone typed a script). Paragraphs that name a real exam are left out. Then the usual helpers start on it.
 */
export async function completeWriteJob(tx: Tx, job: JobRow, raw: unknown) {
  const parsed = written.safeParse(raw);
  if (!parsed.success) throw invalid("The job's result isn't valid");
  const payload = job.payloadJson as { revisionId: string; topic: string | null };
  const [draft] = await tx.select().from(rev).where(eq(rev.id, payload.revisionId));
  if (!draft || draft.status !== "DRAFT" || draft.plainText.trim()) {
    await markSucceeded(tx, job, { stale: true, ai: parsed.data.ai });
    return true;
  }
  const paragraphs = parsed.data.paragraphs.map(tidy).filter((p) => p && !refersToExam(p));
  if (paragraphs.length < 2) throw invalid("The written lesson has too little text");
  const titleText = tidy(parsed.data.title);
  const title = (titleText && !refersToExam(titleText) ? titleText : payload.topic || "A reading").slice(0, 200);
  const summaryText = tidy(parsed.data.summary).slice(0, 1000);
  const doc: RichTextDocument = parseRichText({
    type: "doc",
    content: paragraphs.map((text, i) => ({
      type: "paragraph",
      attrs: { id: `para-${i + 1}` },
      content: [{ type: "text", text }],
    })),
  });
  const [updated] = await tx
    .update(rev)
    .set({
      title,
      summary: summaryText && !refersToExam(summaryText) ? summaryText : null,
      richText: doc,
      plainText: plainTextOf(doc),
      lockVersion: draft.lockVersion + 1,
    })
    .where(eq(rev.id, draft.id))
    .returning();
  const r = updated ?? draft;
  await writeAnnotations(tx, draft.siteId, draft.id, doc);
  const [l] = await tx.select().from(loc).where(eq(loc.id, draft.localizationId));
  if (l) await slugFromTitle(tx, l, title);
  // The lesson's usual helpers, as drafts for an editor to check.
  const current = { ...r, richText: doc };
  await queueQuestionSuggestions(tx, current, doc, job.createdBy);
  await queueSuggestions(tx, current, doc, job.createdBy);
  // Then the translations and grammar, one step at a time, as for a saved script (ADR 0033, 0034).
  await prepareScript(tx, current, job.createdBy);
  await audit(tx, {
    siteId: draft.siteId,
    actorUserId: job.createdBy,
    action: "lesson.auto_written",
    entityType: "revision",
    entityId: draft.id,
    data: { ai: parsed.data.ai, paragraphs: paragraphs.length },
  });
  await markSucceeded(tx, job, { written: true, ai: parsed.data.ai, paragraphs: paragraphs.length });
  return true;
}
