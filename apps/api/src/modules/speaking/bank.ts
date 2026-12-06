import { schema, type Database } from "@english/database";
import { and, count, desc, eq, like, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import { conflict, invalid, notFound, translateDbErrors } from "../../errors";
import { audit } from "../audit";
import { enqueue, markSucceeded, type JobRow } from "../jobs/service";
import { isLooking } from "../lexicon/suggestions";
import { normalize } from "../writing/bank";
import { NOT_AN_EXAM, refersToExam } from "../writing/exam";
import { MAX_QUESTION_CHARS, questionLevel } from "../writing/service";

/**
 * The speaking bank (ADR 0042), built like the writing bank (ADR 0027). An admin asks the local language model
 * (Qwen3-4B) for questions at a level and part; they arrive as drafts, which the admin edits, approves, rejects or
 * archives. An approved question gets natural and academic sample answers (drafted by the model, approved by an
 * admin, or approved as they come when the question was made that way). Learners get approved questions with their
 * approved samples. Only owners and admins can see or change the bank.
 */
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
const { speakingQuestions: questions } = schema;
type Row = typeof questions.$inferSelect;
type SpeakingSamples = schema.SpeakingSamples;
export type SpeakingAuto = schema.SpeakingAuto;

export const QUESTIONS_JOB = "speaking.questions";
export const SAMPLES_JOB = "speaking.samples";
export const BANK_LEVELS = ["A2", "B1", "B2", "C1"] as const;
type BankLevel = (typeof BANK_LEVELS)[number];
export type SpeakingPart = "PART_1" | "PART_2" | "PART_3";
type QuestionStatus = "DRAFT" | "APPROVED" | "ARCHIVED";
export const MAX_BATCH = 10;
const MAX_TOPIC = 60;
const MAX_SAMPLE = 3000;
const MAX_PROMPTS = 5;
const MAX_PROMPT = 150;
const SETS = schema.SPEAKING_SAMPLE_SETS;
/** Every question in a level and part is checked for repeats; a bound far above any bank this site will have. */
const POOL = 2000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tidy = (s: string) => s.replace(/\s+/g, " ").trim();
const partNumber = (part: SpeakingPart) => Number(part.slice(-1)) as 1 | 2 | 3;
const partName = (n: number): SpeakingPart => `PART_${n}` as SpeakingPart;

const questionsKey = () => `speaking-questions:${Date.now()}`;
const samplesPrefix = (id: string) => `speaking-samples:${id}:`;

function checkLevel(level: string): BankLevel {
  if (!(BANK_LEVELS as readonly string[]).includes(level))
    throw invalid("The bank has questions for A2, B1, B2 and C1");
  return level as BankLevel;
}

function checkPart(part: string): SpeakingPart {
  if (part !== "PART_1" && part !== "PART_2" && part !== "PART_3") throw invalid("A part is 1, 2 or 3");
  return part;
}

function cleanQuestion(text: string): string {
  const q = tidy(text);
  if (!q) throw invalid("Write the question first");
  if (q.length > MAX_QUESTION_CHARS) throw invalid(`A question can be up to ${MAX_QUESTION_CHARS} characters`);
  if (refersToExam(q)) throw invalid(NOT_AN_EXAM);
  return q;
}

/** A part 2 card's prompts: up to five short lines, empty ones dropped; none for the other parts. */
function cleanPrompts(prompts: readonly string[] | null | undefined, part: number): string[] {
  if (part !== 2) return [];
  const list = (prompts ?? []).map(tidy).filter(Boolean);
  if (list.length > MAX_PROMPTS) throw invalid(`A card has up to ${MAX_PROMPTS} prompts`);
  for (const p of list) {
    if (p.length > MAX_PROMPT) throw invalid(`A prompt can be up to ${MAX_PROMPT} characters`);
    if (refersToExam(p)) throw invalid(NOT_AN_EXAM);
  }
  return list;
}

function cleanTopic(topic: string | null | undefined): string | null {
  const t = tidy(topic ?? "");
  if (t.length > MAX_TOPIC) throw invalid(`A topic can be up to ${MAX_TOPIC} characters`);
  return t || null;
}

function cleanAuto(auto: SpeakingAuto | null | undefined): SpeakingAuto | null {
  if (!auto?.samples) return null;
  return { samples: true, approve: Boolean(auto.approve) };
}

type State = "IDLE" | "WORKING" | "DONE" | "FAILED";
const stateOf = (job: { status: string } | undefined): State =>
  !job
    ? "IDLE"
    : job.status === "SUCCEEDED"
      ? "DONE"
      : job.status === "FAILED" || job.status === "CANCELLED"
        ? "FAILED"
        : "WORKING";

async function latestJob(db: Database | Tx, siteId: string, prefix: string) {
  const [job] = await db
    .select({ status: schema.jobs.status })
    .from(schema.jobs)
    .where(and(eq(schema.jobs.siteId, siteId), like(schema.jobs.idempotencyKey, `${prefix}%`)))
    .orderBy(desc(schema.jobs.createdAt))
    .limit(1);
  return job;
}

async function questionRow(db: Database | Tx, siteId: string, id: string) {
  if (!UUID.test(id)) throw notFound("Question");
  const [row] = await db
    .select()
    .from(questions)
    .where(and(eq(questions.siteId, siteId), eq(questions.id, id)));
  if (!row) throw notFound("Question");
  return row;
}

/** The level and part's questions (every status), for repeats. */
async function pool(db: Database | Tx, siteId: string, level: BankLevel, part: number) {
  return db
    .select({ text: questions.text, normalized: questions.normalized })
    .from(questions)
    .where(and(eq(questions.siteId, siteId), eq(questions.level, level), eq(questions.part, part)))
    .orderBy(questions.createdAt)
    .limit(POOL);
}

/** A question as admins see it. */
async function asAdmin(db: Database | Tx, row: Row) {
  const job = await latestJob(db, row.siteId, samplesPrefix(row.id));
  return {
    id: row.id,
    level: row.level,
    part: partName(row.part),
    text: row.text,
    prompts: row.prompts,
    topic: row.topic,
    status: row.status as QuestionStatus,
    samplesState: stateOf(job),
    samplesStatus: row.samplesStatus as "DRAFT" | "APPROVED" | null,
    samples: row.samples,
    auto: row.auto,
    createdAt: row.createdAt,
  };
}

export type SpeakingFilter = { level?: string | null; part?: string | null; status?: QuestionStatus | null };

/** The bank's questions, newest first, with the counts per level, part and status, and the job's state. */
export async function overview(db: Database, siteId: string, filter: SpeakingFilter = {}) {
  const state = stateOf(await latestJob(db, siteId, "speaking-questions:"));
  const counts = await db
    .select({ level: questions.level, part: questions.part, status: questions.status, count: count() })
    .from(questions)
    .where(eq(questions.siteId, siteId))
    .groupBy(questions.level, questions.part, questions.status);
  const rows = await db
    .select()
    .from(questions)
    .where(
      and(
        eq(questions.siteId, siteId),
        filter.level ? eq(questions.level, checkLevel(filter.level)) : undefined,
        filter.part ? eq(questions.part, partNumber(checkPart(filter.part))) : undefined,
        filter.status ? eq(questions.status, filter.status) : undefined
      )
    )
    .orderBy(desc(questions.createdAt), questions.text)
    .limit(200);
  return {
    state,
    error:
      state === "FAILED"
        ? "The local AI couldn't make the questions. Check Qwen3-4B is running, then try again."
        : null,
    counts: counts.map((c) => ({ ...c, part: partName(c.part), status: c.status as QuestionStatus })),
    questions: await Promise.all(rows.map((r) => asAdmin(db, r))),
  };
}

export async function question(db: Database | Tx, siteId: string, id: string) {
  return asAdmin(db, await questionRow(db, siteId, id));
}

/** Up to MAX_BATCH new draft questions for a level and part, made in the background. */
export async function generateQuestions(
  db: Database,
  actorUserId: string,
  siteId: string,
  level: string,
  part: string,
  howMany: number,
  topic?: string | null,
  auto?: SpeakingAuto | null
) {
  const lvl = checkLevel(level);
  const n = partNumber(checkPart(part));
  if (!Number.isInteger(howMany) || howMany < 1 || howMany > MAX_BATCH) {
    throw invalid(`Ask for 1 to ${MAX_BATCH} questions at a time`);
  }
  const subject = cleanTopic(topic);
  return db.transaction(async (tx) => {
    if (await isLooking(tx, siteId, "speaking-questions:")) throw conflict("Questions are already being made");
    const avoid = await pool(tx, siteId, lvl, n);
    await enqueue(tx, {
      siteId,
      type: QUESTIONS_JOB,
      idempotencyKey: questionsKey(),
      createdBy: actorUserId,
      maxAttempts: 2,
      payload: {
        level: lvl,
        part: n,
        count: howMany,
        topic: subject,
        avoid: avoid.map((r) => r.text),
        auto: cleanAuto(auto),
      },
    });
    return true;
  });
}

async function queueSamples(tx: Tx, row: Row, actorUserId: string | null, approve = false) {
  await enqueue(tx, {
    siteId: row.siteId,
    type: SAMPLES_JOB,
    idempotencyKey: `${samplesPrefix(row.id)}${Date.now()}`,
    createdBy: actorUserId,
    maxAttempts: 2,
    payload: {
      questionId: row.id,
      question: row.text,
      prompts: row.prompts,
      level: row.level,
      part: row.part,
      sets: SETS,
      approve,
    },
  });
}

async function approvedQuestion(tx: Tx, siteId: string, id: string) {
  const row = await questionRow(tx, siteId, id);
  if (row.status !== "APPROVED") throw conflict("Approve the question first");
  return row;
}

export async function generateSamples(db: Database, actorUserId: string, siteId: string, id: string) {
  return db.transaction(async (tx) => {
    const row = await approvedQuestion(tx, siteId, id);
    if (await isLooking(tx, siteId, samplesPrefix(row.id))) throw conflict("Sample answers are already being made");
    await queueSamples(tx, row, actorUserId);
    return true;
  });
}

// --- The worker's results

const madeQuestions = z.strictObject({
  ai: z.boolean(),
  questions: z
    .array(z.strictObject({ text: z.string().max(1000), prompts: z.array(z.string().max(500)).max(10) }))
    .max(50),
});
const sample = z.object({ text: z.string().max(MAX_SAMPLE), note: z.string().max(500) });
const sampleSet = z.object({ natural: sample, academic: sample });
const madeSamples = z.object({ sets: z.array(sampleSet).min(1).max(SETS) });

/** New questions are saved as drafts; exact repeats and anything naming a real exam are skipped. */
export async function completeQuestionsJob(tx: Tx, job: JobRow, raw: unknown) {
  const parsed = madeQuestions.safeParse(raw);
  if (!parsed.success) throw invalid("The job's result isn't valid");
  const payload = job.payloadJson as {
    level: BankLevel;
    part: number;
    topic: string | null;
    auto?: SpeakingAuto | null;
  };
  const taken = new Set((await pool(tx, job.siteId, payload.level, payload.part)).map((r) => r.normalized));
  let added = 0;
  for (const q of parsed.data.questions) {
    const text = tidy(q.text);
    const normalized = normalize(text);
    const prompts =
      payload.part === 2
        ? q.prompts
            .map(tidy)
            .filter((p) => p && p.length <= MAX_PROMPT && !refersToExam(p))
            .slice(0, MAX_PROMPTS)
        : [];
    if (!text || text.length > MAX_QUESTION_CHARS || !normalized || refersToExam(text) || taken.has(normalized))
      continue;
    const [row] = await tx
      .insert(questions)
      .values({
        siteId: job.siteId,
        level: payload.level,
        part: payload.part,
        text,
        normalized,
        prompts,
        topic: payload.topic,
        auto: payload.auto ?? null,
        createdBy: job.createdBy,
      })
      .onConflictDoNothing()
      .returning({ id: questions.id });
    if (!row) continue;
    taken.add(normalized);
    added++;
  }
  await markSucceeded(tx, job, { added, ai: parsed.data.ai });
  return true;
}

/** Drafted sample answers replace the question's (approved ones too: the admin asked for new ones). */
export async function completeSamplesJob(tx: Tx, job: JobRow, raw: unknown) {
  const parsed = madeSamples.safeParse(raw);
  const sets = parsed.success ? parsed.data.sets.filter((x) => tidy(x.natural.text) && tidy(x.academic.text)) : [];
  if (!sets.length) throw invalid("The job's result isn't valid");
  const payload = job.payloadJson as { questionId: string; question: string; approve?: boolean };
  const [row] = await tx.select().from(questions).where(eq(questions.id, payload.questionId));
  // The question changed (or went) while they were being made: they don't fit it any more.
  if (!row || row.text !== payload.question) {
    await markSucceeded(tx, job, { stale: true });
    return true;
  }
  const exam = sets.some((x) => refersToExam(x.natural.text) || refersToExam(x.academic.text));
  const approved = Boolean(payload.approve) && !exam;
  await tx
    .update(questions)
    .set({ samples: sets, samplesStatus: approved ? "APPROVED" : "DRAFT" })
    .where(eq(questions.id, row.id));
  if (approved) {
    await audit(tx, {
      siteId: row.siteId,
      actorUserId: job.createdBy,
      action: "speaking.samples.auto_approved",
      entityType: "speaking_question",
      entityId: row.id,
    });
  }
  await markSucceeded(tx, job, { saved: true, sets: sets.length, approved });
  return true;
}

// --- Admins' decisions

export async function updateQuestion(
  db: Database,
  actorUserId: string,
  siteId: string,
  id: string,
  text: string,
  prompts?: readonly string[] | null,
  topic?: string | null
) {
  const q = cleanQuestion(text);
  const subject = cleanTopic(topic);
  return translateDbErrors(
    () =>
      db.transaction(async (tx) => {
        const row = await questionRow(tx, siteId, id);
        await tx
          .update(questions)
          .set({
            text: q,
            normalized: normalize(q),
            prompts: prompts === undefined || prompts === null ? row.prompts : cleanPrompts(prompts, row.part),
            topic: subject,
          })
          .where(eq(questions.id, row.id));
        await audit(tx, {
          siteId,
          actorUserId,
          action: "speaking.question.edited",
          entityType: "speaking_question",
          entityId: row.id,
        });
        return question(tx, siteId, row.id);
      }),
    { unique: "The bank already has this question for this level and part" }
  );
}

export async function setStatus(db: Database, actorUserId: string, siteId: string, id: string, status: QuestionStatus) {
  return db.transaction(async (tx) => {
    const row = await questionRow(tx, siteId, id);
    await tx
      .update(questions)
      .set({ status, decidedBy: actorUserId, decidedAt: new Date() })
      .where(eq(questions.id, row.id));
    await audit(tx, {
      siteId,
      actorUserId,
      action: `speaking.question.${status.toLowerCase()}`,
      entityType: "speaking_question",
      entityId: row.id,
    });
    // Approving makes the sample answers it was made with (only now, so rejected questions cost no AI time).
    if (status === "APPROVED" && row.status !== "APPROVED" && row.auto?.samples && !row.samples?.length) {
      if (!(await isLooking(tx, siteId, samplesPrefix(row.id)))) {
        await queueSamples(tx, row, actorUserId, row.auto.approve);
      }
    }
    return question(tx, siteId, row.id);
  });
}

export async function deleteQuestion(db: Database, actorUserId: string, siteId: string, id: string) {
  return db.transaction(async (tx) => {
    const row = await questionRow(tx, siteId, id);
    await tx.delete(questions).where(eq(questions.id, row.id));
    await audit(tx, {
      siteId,
      actorUserId,
      action: "speaking.question.rejected",
      entityType: "speaking_question",
      entityId: row.id,
      data: { level: row.level, part: row.part },
    });
    return true;
  });
}

function cleanSet(input: SpeakingSamples): SpeakingSamples {
  const one = (s: { text: string; note: string }, what: string) => {
    const text = s.text.trim().replace(/[ \t]+/g, " ");
    if (!text) throw invalid(`Write the ${what} sample answer`);
    if (text.length > MAX_SAMPLE) throw invalid(`A sample answer can be up to ${MAX_SAMPLE} characters`);
    if (refersToExam(text)) throw invalid(NOT_AN_EXAM);
    const note = tidy(s.note);
    if (note.length > 300) throw invalid("A note can be up to 300 characters");
    return { text, note };
  };
  return { natural: one(input.natural, "natural"), academic: one(input.academic, "academic") };
}

export async function approveSamples(
  db: Database,
  actorUserId: string,
  siteId: string,
  id: string,
  input: readonly SpeakingSamples[]
) {
  if (!input.length || input.length > SETS) throw invalid(`A question has one to ${SETS} sets of sample answers`);
  const samples = input.map(cleanSet);
  return db.transaction(async (tx) => {
    const row = await approvedQuestion(tx, siteId, id);
    await tx.update(questions).set({ samples, samplesStatus: "APPROVED" }).where(eq(questions.id, row.id));
    await audit(tx, {
      siteId,
      actorUserId,
      action: "speaking.samples.approved",
      entityType: "speaking_question",
      entityId: row.id,
      data: { sets: samples.length },
    });
    return question(tx, siteId, row.id);
  });
}

// --- What learners get: approved questions only, with approved sample answers

const forLearner = (row: Row) => ({
  id: row.id,
  level: row.level,
  part: partName(row.part),
  text: row.text,
  prompts: row.prompts,
  topic: row.topic,
  samples: row.samplesStatus === "APPROVED" ? row.samples : null,
});

/** A random approved question for the level and part, not one of `exclude` unless there's nothing else. */
export async function randomQuestion(
  db: Database,
  siteId: string,
  level: string,
  part: string,
  exclude: readonly string[] | null | undefined
) {
  const lvl = questionLevel(level);
  const n = partNumber(checkPart(part));
  const skip = (exclude ?? []).filter((id) => UUID.test(id)).slice(0, 200);
  const pick = (avoid: string[]) =>
    db
      .select()
      .from(questions)
      .where(
        and(
          eq(questions.siteId, siteId),
          eq(questions.level, lvl),
          eq(questions.part, n),
          eq(questions.status, "APPROVED"),
          avoid.length ? notInArray(questions.id, avoid) : undefined
        )
      )
      .orderBy(sql`random()`)
      .limit(1);
  let [row] = await pick(skip);
  if (!row && skip.length) [row] = await pick([]);
  return row ? forLearner(row) : null;
}

export async function questionById(db: Database, siteId: string, id: string) {
  if (!UUID.test(id)) return null;
  const [row] = await db
    .select()
    .from(questions)
    .where(and(eq(questions.siteId, siteId), eq(questions.id, id), eq(questions.status, "APPROVED")));
  return row ? forLearner(row) : null;
}

export async function listQuestions(db: Database, siteId: string, level: string, part: string) {
  return db
    .select({ id: questions.id, text: questions.text, topic: questions.topic })
    .from(questions)
    .where(
      and(
        eq(questions.siteId, siteId),
        eq(questions.level, questionLevel(level)),
        eq(questions.part, partNumber(checkPart(part))),
        eq(questions.status, "APPROVED")
      )
    )
    .orderBy(questions.topic, questions.text)
    .limit(200);
}
