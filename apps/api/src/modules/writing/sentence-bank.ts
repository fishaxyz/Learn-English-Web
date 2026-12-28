import { schema, type Database } from "@english/database";
import { and, count, desc, eq, inArray, like, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import { conflict, invalid, notFound } from "../../errors";
import { audit } from "../audit";
import { enqueue, markSucceeded, type JobRow } from "../jobs/service";
import { isLooking } from "../lexicon/suggestions";

/**
 * The sentence bank (ADR 0048): prompts for "Build a sentence" (ADR 0047). An admin asks the local language model
 * (the main model, in the background) for prompts at a level and on a topic; they arrive as drafts, which the admin
 * edits, approves, rejects or archives. Learners get random approved prompts one at a time; when a level and topic
 * have none, the website has the AI write them live, as before. Only owners and admins can see or change the bank.
 */
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
const { sentencePrompts: prompts } = schema;

export const SENTENCES_JOB = "writing.sentences";
export const SENTENCE_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
export const SENTENCE_TOPIC_KEYS = ["daily-life", "work", "travel", "food", "study", "health", "shopping"] as const;
export type SentenceLevel = (typeof SENTENCE_LEVELS)[number];
export type SentenceTopicKey = (typeof SENTENCE_TOPIC_KEYS)[number];
export type PromptStatus = "DRAFT" | "APPROVED" | "ARCHIVED";
export const MAX_BATCH = 20;
const MAX_PROMPT = 200;
const MAX_ANSWER = 400;
/** Every prompt in the level is sent for the worker to avoid; a bound far above any bank this site will have. */
const LEVEL_POOL = 5000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tidy = (s: string) => s.replace(/\s+/g, " ").trim();
const KEY = "writing-sentences:";

/** The prompt's word groups in lower case, single-spaced: "Who / greet?" and "who/greet" are the same prompt. */
export const normalize = (prompt: string) =>
  prompt
    .split("/")
    .map((g) =>
      tidy(g)
        .toLowerCase()
        .replace(/[?.!]+$/u, "")
        .trim()
    )
    .filter(Boolean)
    .join(" / ");

export function checkLevel(level: string): SentenceLevel {
  if (!(SENTENCE_LEVELS as readonly string[]).includes(level)) throw invalid("Choose a level from A1 to C2");
  return level as SentenceLevel;
}

export function checkTopic(topic: string): SentenceTopicKey {
  if (!(SENTENCE_TOPIC_KEYS as readonly string[]).includes(topic)) throw invalid("Choose one of the topics");
  return topic as SentenceTopicKey;
}

/** An admin's prompt and answer, tidied: at least two word groups, and a sentence that ends like one. */
export function cleanPrompt(prompt: string, answer: string) {
  const p = tidy(prompt);
  const a = tidy(answer);
  if (normalize(p).split(" / ").length < 2) throw invalid("A prompt needs at least two word groups split by /");
  if (p.length > MAX_PROMPT) throw invalid(`A prompt can be up to ${MAX_PROMPT} characters`);
  if (!a) throw invalid("Write the model answer");
  if (a.length > MAX_ANSWER) throw invalid(`An answer can be up to ${MAX_ANSWER} characters`);
  if (!/[.?!]$/u.test(a)) throw invalid("The model answer should end with . ? or !");
  return { prompt: p, answer: a };
}

type State = "IDLE" | "WORKING" | "DONE" | "FAILED";
const stateOf = (status: string | undefined): State =>
  !status
    ? "IDLE"
    : status === "SUCCEEDED"
      ? "DONE"
      : status === "FAILED" || status === "CANCELLED"
        ? "FAILED"
        : "WORKING";

export type SentenceBankFilter = { level?: string | null; topic?: string | null; status?: PromptStatus | null };

/** Counts per level, topic and status, the latest job's state, and up to 300 prompts matching the filter. */
export async function overview(db: Database, siteId: string, filter: SentenceBankFilter = {}) {
  const [job] = await db
    .select({ status: schema.jobs.status, resultJson: schema.jobs.resultJson })
    .from(schema.jobs)
    .where(and(eq(schema.jobs.siteId, siteId), like(schema.jobs.idempotencyKey, `${KEY}%`)))
    .orderBy(desc(schema.jobs.createdAt))
    .limit(1);
  const state = stateOf(job?.status);
  const counts = await db
    .select({ level: prompts.level, topic: prompts.topic, status: prompts.status, count: count() })
    .from(prompts)
    .where(eq(prompts.siteId, siteId))
    .groupBy(prompts.level, prompts.topic, prompts.status);
  const rows = await db
    .select()
    .from(prompts)
    .where(
      and(
        eq(prompts.siteId, siteId),
        filter.level ? eq(prompts.level, checkLevel(filter.level)) : undefined,
        filter.topic ? eq(prompts.topic, checkTopic(filter.topic)) : undefined,
        filter.status ? eq(prompts.status, filter.status) : undefined
      )
    )
    .orderBy(desc(prompts.createdAt), prompts.prompt)
    .limit(300);
  const result = job?.resultJson as { added?: number } | null | undefined;
  return {
    state,
    added: state === "DONE" ? (result?.added ?? 0) : null,
    error: state === "FAILED" ? "The local AI couldn't write the prompts. Check it's running, then try again." : null,
    counts: counts.map((c) => ({ ...c, status: c.status as PromptStatus })),
    prompts: rows.map((r) => ({ ...r, status: r.status as PromptStatus })),
  };
}

/** Up to MAX_BATCH new draft prompts for a level and topic, written in the background. */
export async function generate(
  db: Database,
  actorUserId: string,
  siteId: string,
  level: string,
  topic: string,
  howMany: number
) {
  const lvl = checkLevel(level);
  const subject = checkTopic(topic);
  if (!Number.isInteger(howMany) || howMany < 1 || howMany > MAX_BATCH) {
    throw invalid(`Ask for 1 to ${MAX_BATCH} prompts at a time`);
  }
  return db.transaction(async (tx) => {
    if (await isLooking(tx, siteId, KEY)) throw conflict("Prompts are already being written");
    const pool = await tx
      .select({ prompt: prompts.prompt })
      .from(prompts)
      .where(and(eq(prompts.siteId, siteId), eq(prompts.level, lvl)))
      .orderBy(prompts.createdAt)
      .limit(LEVEL_POOL);
    await enqueue(tx, {
      siteId,
      type: SENTENCES_JOB,
      idempotencyKey: `${KEY}${Date.now()}`,
      createdBy: actorUserId,
      maxAttempts: 2,
      payload: { level: lvl, topic: subject, count: howMany, avoid: pool.map((p) => p.prompt) },
    });
    return true;
  });
}

const madePrompts = z.object({
  ai: z.boolean(),
  prompts: z.array(z.object({ prompt: z.string(), answer: z.string() })).max(MAX_BATCH),
});

/** The worker's prompts, saved as drafts; repeats of a prompt the level has (in any state) and bad ones skipped. */
export async function completeJob(tx: Tx, job: JobRow, raw: unknown) {
  const parsed = madePrompts.safeParse(raw);
  if (!parsed.success) throw invalid("The job's result isn't valid");
  const payload = job.payloadJson as { level: SentenceLevel; topic: SentenceTopicKey };
  let added = 0;
  for (const made of parsed.data.prompts) {
    let clean: { prompt: string; answer: string };
    try {
      clean = cleanPrompt(made.prompt, made.answer);
    } catch {
      continue;
    }
    const [row] = await tx
      .insert(prompts)
      .values({
        siteId: job.siteId,
        level: payload.level,
        topic: payload.topic,
        ...clean,
        normalized: normalize(clean.prompt),
        createdBy: job.createdBy,
      })
      .onConflictDoNothing()
      .returning({ id: prompts.id });
    if (row) added++;
  }
  await markSucceeded(tx, job, { added, ai: parsed.data.ai });
  return true;
}

async function row(db: Database | Tx, siteId: string, id: string) {
  if (!UUID.test(id)) throw notFound("Prompt");
  const [found] = await db
    .select()
    .from(prompts)
    .where(and(eq(prompts.siteId, siteId), eq(prompts.id, id)));
  if (!found) throw notFound("Prompt");
  return { ...found, status: found.status as PromptStatus };
}

/** An admin's edit of a prompt, its answer and topic. */
export async function update(
  db: Database,
  actorUserId: string,
  siteId: string,
  id: string,
  input: { prompt: string; answer: string; topic: string }
) {
  const clean = cleanPrompt(input.prompt, input.answer);
  const topic = checkTopic(input.topic);
  return db.transaction(async (tx) => {
    const found = await row(tx, siteId, id);
    const normalized = normalize(clean.prompt);
    const [same] = await tx
      .select({ id: prompts.id })
      .from(prompts)
      .where(and(eq(prompts.siteId, siteId), eq(prompts.level, found.level), eq(prompts.normalized, normalized)));
    if (same && same.id !== found.id) throw conflict("The level already has this prompt");
    await tx
      .update(prompts)
      .set({ ...clean, normalized, topic, updatedAt: new Date() })
      .where(eq(prompts.id, found.id));
    await audit(tx, {
      siteId,
      actorUserId,
      action: "writing.sentence.edited",
      entityType: "sentence_prompt",
      entityId: found.id,
      data: { level: found.level },
    });
    return row(tx, siteId, found.id);
  });
}

/** Approve, archive or return to drafts several prompts at once (the list's tick boxes, or one). */
export async function setStatus(
  db: Database,
  actorUserId: string,
  siteId: string,
  ids: readonly string[],
  status: PromptStatus
) {
  const chosen = [...new Set(ids)].filter((id) => UUID.test(id)).slice(0, 300);
  if (!chosen.length) return 0;
  return db.transaction(async (tx) => {
    const changed = await tx
      .update(prompts)
      .set({ status, decidedBy: actorUserId, decidedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(prompts.siteId, siteId), inArray(prompts.id, chosen)))
      .returning({ id: prompts.id });
    await audit(tx, {
      siteId,
      actorUserId,
      action: `writing.sentence.${status.toLowerCase()}`,
      entityType: "sentence_prompt",
      entityId: changed[0]?.id ?? (chosen[0] as string),
      data: { count: changed.length },
    });
    return changed.length;
  });
}

/** Reject (delete) prompts. */
export async function remove(db: Database, actorUserId: string, siteId: string, ids: readonly string[]) {
  const chosen = [...new Set(ids)].filter((id) => UUID.test(id)).slice(0, 300);
  if (!chosen.length) return 0;
  return db.transaction(async (tx) => {
    const gone = await tx
      .delete(prompts)
      .where(and(eq(prompts.siteId, siteId), inArray(prompts.id, chosen)))
      .returning({ id: prompts.id });
    await audit(tx, {
      siteId,
      actorUserId,
      action: "writing.sentence.rejected",
      entityType: "sentence_prompt",
      entityId: gone[0]?.id ?? (chosen[0] as string),
      data: { count: gone.length },
    });
    return gone.length;
  });
}

/**
 * Up to `howMany` random approved prompts for the level and topic, none of `exclude` (those already practised)
 * while there are others; when every one has been seen, they come round again. Empty when the bank has none.
 */
export async function randomPrompts(
  db: Database,
  siteId: string,
  level: string,
  /** null: every topic, mixed. */
  topic: string | null,
  exclude: readonly string[] | null | undefined,
  howMany = 5
) {
  const lvl = checkLevel(level);
  const subject = topic === null ? null : checkTopic(topic);
  const skip = (exclude ?? []).filter((id) => UUID.test(id)).slice(-500);
  const pick = (avoid: string[]) =>
    db
      .select({ id: prompts.id, prompt: prompts.prompt, answer: prompts.answer })
      .from(prompts)
      .where(
        and(
          eq(prompts.siteId, siteId),
          eq(prompts.level, lvl),
          subject === null ? undefined : eq(prompts.topic, subject),
          eq(prompts.status, "APPROVED"),
          avoid.length ? notInArray(prompts.id, avoid) : undefined
        )
      )
      .orderBy(sql`random()`)
      .limit(howMany);
  const fresh = await pick(skip);
  return fresh.length || !skip.length ? fresh : pick([]);
}
