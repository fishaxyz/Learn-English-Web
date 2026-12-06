import { createHash } from "node:crypto";
import { schema, type Database } from "@english/database";
import { and, count, desc, eq, inArray, like, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import { conflict, invalid, notFound, translateDbErrors } from "../../errors";
import { audit } from "../audit";
import { enqueue, markSucceeded, type JobRow } from "../jobs/service";
import { isLooking } from "../lexicon/suggestions";
import { normalize } from "../writing/bank";
import { NOT_AN_EXAM, refersToExam } from "../writing/exam";
import { MAX_QUESTION_CHARS, questionLevel } from "../writing/service";
import { SINGLE_MODEL } from "../audio/service";
import type { MediaStorage } from "../media/storage";
import { trackLabel, type VoiceCatalog } from "../tts/voices";

/**
 * The speaking bank (ADR 0042), built like the writing bank (ADR 0027). An admin asks the local language model
 * (Qwen3-14B) for questions at a level and part; they arrive as drafts, which the admin edits, approves, rejects or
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
export const VOICE_JOB = "speaking.voice";
export const TRANSLATE_JOB = "speaking.translate";
const TRANSLATION_LOCALES = ["vi", "fr", "de"] as const;
type Locale = (typeof TRANSLATION_LOCALES)[number];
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
const voicePrefix = (id: string) => `speaking-voice:${id}:`;
const translatePrefix = (id: string) => `speaking-translate:${id}:`;
const hashOf = (text: string) => createHash("sha256").update(text).digest("hex");
/** The longest sample answer one request reads (a Part 2 answer is a few hundred words). */
const MAX_VOICE_TEXT = 3000;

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
    .select({
      id: schema.jobs.id,
      type: schema.jobs.type,
      status: schema.jobs.status,
      payload: schema.jobs.payloadJson,
      attempts: schema.jobs.attempts,
      maxAttempts: schema.jobs.maxAttempts,
      startedAt: schema.jobs.startedAt,
      progressDone: schema.jobs.progressDone,
      progressTotal: schema.jobs.progressTotal,
      lastError: schema.jobs.lastError,
      createdAt: schema.jobs.createdAt,
      updatedAt: schema.jobs.updatedAt,
    })
    .from(schema.jobs)
    .where(and(eq(schema.jobs.siteId, siteId), like(schema.jobs.idempotencyKey, `${prefix}%`)))
    .orderBy(desc(schema.jobs.createdAt))
    .limit(1);
  return job;
}

type Job = NonNullable<Awaited<ReturnType<typeof latestJob>>>;

/** How many steps a speaking job has: questions to write, sets of sample answers, answers to read or translate. */
function stepsOf(job: Job) {
  const p = (job.payload ?? {}) as { count?: number; sets?: number; items?: unknown[]; locales?: unknown[] };
  if (job.type === QUESTIONS_JOB) return p.count ?? 1;
  if (job.type === SAMPLES_JOB) return p.sets ?? SETS;
  if (job.type === TRANSLATE_JOB) return (p.items?.length ?? 0) * (p.locales?.length ?? 0) || 1;
  return p.items?.length ?? 1;
}

/** Shown when a job fails: its error without the worker's prefixes, kept short. */
const shortError = (error: string | null) =>
  error ? error.replace(/^(provider error:\s*)?/i, "").slice(0, 240) : null;

/**
 * Where a speaking job has got to, for admins watching it: queued (and how many jobs are ahead of it), working
 * (step by step), waiting to try again, done or failed.
 */
async function taskOf(db: Database | Tx, job: Job | undefined) {
  if (!job) return null;
  const total = job.progressTotal ?? stepsOf(job);
  const finished = job.status === "SUCCEEDED" || job.status === "FAILED" || job.status === "CANCELLED";
  let ahead = 0;
  if (job.status === "QUEUED") {
    const [row] = await db
      .select({ n: count() })
      .from(schema.jobs)
      .where(
        sql`(${schema.jobs.status} = 'RUNNING' or (${schema.jobs.status} = 'QUEUED' and ${schema.jobs.availableAt} <= now()))
          and (${schema.jobs.availableAt}, ${schema.jobs.createdAt}) <
            (select j.available_at, j.created_at from jobs j where j.id = ${job.id})`
      );
    ahead = row?.n ?? 0;
  }
  return {
    phase:
      job.status === "SUCCEEDED"
        ? ("DONE" as const)
        : finished
          ? ("FAILED" as const)
          : job.status === "RUNNING"
            ? ("WORKING" as const)
            : job.attempts > 0
              ? ("RETRYING" as const)
              : ("WAITING" as const),
    queuedAt: job.createdAt,
    startedAt: job.startedAt,
    finishedAt: finished ? job.updatedAt : null,
    done: job.status === "SUCCEEDED" ? total : (job.progressDone ?? 0),
    total,
    ahead,
    attempt: job.attempts,
    maxAttempts: job.maxAttempts,
    error: job.status === "SUCCEEDED" ? null : shortError(job.lastError),
  };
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
  const voiceJob = await latestJob(db, row.siteId, voicePrefix(row.id));
  const translateJob = await latestJob(db, row.siteId, translatePrefix(row.id));
  return {
    voiceState: stateOf(voiceJob),
    voiceTask: await taskOf(db, voiceJob),
    translateState: stateOf(translateJob),
    translateTask: await taskOf(db, translateJob),
    samplesTask: await taskOf(db, job),
    translations: translationsOf(row, false),
    /** The stored voice and samples, for `withVoice` to turn into links (the resolvers have the storage). */
    raw: { voice: row.voice, samples: row.samples, samplesApproved: row.samplesStatus === "APPROVED" },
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
    hints: row.hints,
    createdAt: row.createdAt,
  };
}

export type SpeakingFilter = { level?: string | null; part?: string | null; status?: QuestionStatus | null };

/** The bank's questions, newest first, with the counts per level, part and status, and the job's state. */
export async function overview(db: Database, siteId: string, filter: SpeakingFilter = {}) {
  const questionsJob = await latestJob(db, siteId, "speaking-questions:");
  const state = stateOf(questionsJob);
  const task = await taskOf(db, questionsJob);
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
    task,
    error:
      state === "FAILED"
        ? "The local AI couldn't make the questions. Check Qwen3-14B is running, then try again."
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

/**
 * Asks the worker for sample answers: all the sets, or (`only`) one set written again, shown the other sets' answers
 * so it comes out different from them.
 */
async function queueSamples(tx: Tx, row: Row, actorUserId: string | null, approve = false, only: number | null = null) {
  const others =
    only === null ? [] : (row.samples ?? []).flatMap((s, i) => (i === only ? [] : [s.natural.text, s.academic.text]));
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
      sets: only === null ? SETS : 1,
      ...(only === null ? {} : { set: only, earlier: others }),
      approve,
    },
  });
}

async function approvedQuestion(tx: Tx, siteId: string, id: string) {
  const row = await questionRow(tx, siteId, id);
  if (row.status !== "APPROVED") throw conflict("Approve the question first");
  return row;
}

export async function generateSamples(
  db: Database,
  actorUserId: string,
  siteId: string,
  id: string,
  set: number | null = null
) {
  return db.transaction(async (tx) => {
    const row = await approvedQuestion(tx, siteId, id);
    if (set !== null && (!Number.isInteger(set) || set < 0 || set >= (row.samples?.length ?? 0)))
      throw invalid("That set of sample answers doesn't exist");
    if (await isLooking(tx, siteId, samplesPrefix(row.id))) throw conflict("Sample answers are already being made");
    await queueSamples(tx, row, actorUserId, false, set);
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
  const payload = job.payloadJson as { questionId: string; question: string; approve?: boolean; set?: number };
  const [row] = await tx.select().from(questions).where(eq(questions.id, payload.questionId));
  // The question changed (or went) while they were being made: they don't fit it any more.
  if (!row || row.text !== payload.question) {
    await markSucceeded(tx, job, { stale: true });
    return true;
  }
  const exam = sets.some((x) => refersToExam(x.natural.text) || refersToExam(x.academic.text));
  const approved = Boolean(payload.approve) && !exam;
  // One set written again replaces just that set; the others stay as they are (their voice and translations too).
  // The new answers' voice and translations start again from nothing: the old ones read other words.
  const kept = row.samples ?? [];
  const only = typeof payload.set === "number" ? payload.set : null;
  const [fresh] = sets;
  const next =
    only !== null && fresh
      ? only < kept.length
        ? kept.map((s, i) => (i === only ? fresh : s))
        : [...kept, fresh].slice(0, SETS)
      : sets;
  const replaced = (set: number) => only === null || set === only;
  const files = (row.voice?.files ?? []).filter((f) => !replaced(f.set));
  await tx
    .update(questions)
    .set({
      samples: next,
      samplesStatus: approved ? "APPROVED" : "DRAFT",
      translations: (row.translations ?? []).filter((t) => !replaced(t.set)),
      voice: row.voice && files.length ? { ...row.voice, files } : null,
    })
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

// --- Uploaded question packs, and hints (ADR 0042, update): written by an admin, with their own sample answers

const MAX_IMPORT = 50;
const MAX_HINT = 300;
const MAX_HINT_ITEMS = 15;

type HintsInput = {
  ideas: readonly string[];
  start?: { text: string; translation?: string | null } | null;
  words: readonly { text: string; translation?: string | null }[];
  structures: readonly { pattern: string; example?: string | null; translation?: string | null }[];
};

/** Hints tidied and capped; null when nothing is left (so a question with empty hints shows none). */
function cleanHints(input: HintsInput | null | undefined): schema.SpeakingHints | null {
  if (!input) return null;
  const line = (s: string | null | undefined) => {
    const t = tidy(s ?? "");
    if (t.length > MAX_HINT) throw invalid(`A hint can be up to ${MAX_HINT} characters`);
    return t;
  };
  const ideas = input.ideas.map(line).filter(Boolean).slice(0, MAX_HINT_ITEMS);
  const startText = line(input.start?.text);
  const start = startText ? { text: startText, translation: line(input.start?.translation) || null } : null;
  const words = input.words
    .map((w) => ({ text: line(w.text), translation: line(w.translation) || null }))
    .filter((w) => w.text)
    .slice(0, MAX_HINT_ITEMS * 2);
  const structures = input.structures
    .map((x) => ({
      pattern: line(x.pattern),
      example: line(x.example) || null,
      translation: line(x.translation) || null,
    }))
    .filter((x) => x.pattern)
    .slice(0, MAX_HINT_ITEMS);
  return ideas.length || start || words.length || structures.length ? { ideas, start, words, structures } : null;
}

type ImportQuestion = {
  text: string;
  prompts?: readonly string[] | null;
  hints?: HintsInput | null;
  samples: readonly { natural: { text: string; note: string }; academic: { text: string; note: string } }[];
};

/**
 * An uploaded pack: each question saved as a draft at the level and part, with its hints and its sets of sample
 * answers (the admin's own, so approved; learners see them once the question is approved). Questions the bank
 * already has, or that name a real exam, are skipped and listed.
 */
export async function importQuestions(
  db: Database,
  actorUserId: string,
  siteId: string,
  level: string,
  part: string,
  topic: string | null | undefined,
  pack: readonly ImportQuestion[]
) {
  const lvl = checkLevel(level);
  const n = partNumber(checkPart(part));
  const subject = cleanTopic(topic);
  if (!pack.length) throw invalid("The file has no questions");
  if (pack.length > MAX_IMPORT) throw invalid(`Upload up to ${MAX_IMPORT} questions at a time`);
  const rows = pack.map((q, i) => {
    const text = tidy(q.text);
    const where = `Question ${i + 1}`;
    if (!text || text.length > MAX_QUESTION_CHARS)
      throw invalid(`${where} needs a text of up to ${MAX_QUESTION_CHARS} characters`);
    const prompts = n === 2 ? (q.prompts ?? []).map(tidy).filter(Boolean).slice(0, MAX_PROMPTS) : [];
    if (prompts.some((p) => p.length > MAX_PROMPT))
      throw invalid(`${where}: a prompt can be up to ${MAX_PROMPT} characters`);
    if (q.samples.length > SETS) throw invalid(`${where} has more than ${SETS} sets of sample answers`);
    const samples = q.samples.map((s, k) => {
      const set = (a: { text: string; note: string }, kind: string) => {
        const t = tidy(a.text);
        if (!t || t.length > MAX_SAMPLE)
          throw invalid(`${where}, Samples ${k + 1}: the ${kind} answer is missing or too long`);
        return { text: t, note: tidy(a.note).slice(0, 500) };
      };
      return { natural: set(s.natural, "natural"), academic: set(s.academic, "academic") };
    });
    return { text, normalized: normalize(text), prompts, samples, hints: cleanHints(q.hints) };
  });
  return db.transaction(async (tx) => {
    let added = 0;
    const skipped: string[] = [];
    for (const r of rows) {
      if (!r.normalized || refersToExam(r.text)) {
        skipped.push(r.text);
        continue;
      }
      const [row] = await tx
        .insert(questions)
        .values({
          siteId,
          level: lvl,
          part: n,
          text: r.text,
          normalized: r.normalized,
          prompts: r.prompts,
          topic: subject,
          hints: r.hints,
          samples: r.samples.length ? r.samples : null,
          samplesStatus: r.samples.length ? "APPROVED" : null,
          createdBy: actorUserId,
        })
        .onConflictDoNothing()
        .returning({ id: questions.id });
      if (row) added++;
      else skipped.push(r.text);
    }
    await audit(tx, {
      siteId,
      actorUserId,
      action: "speaking.questions.imported",
      entityType: "site",
      entityId: siteId,
      data: { level: lvl, part: n, added, skipped: skipped.length },
    });
    return { added, skipped };
  });
}

/** Replaces a question's hints (null, or empty hints, removes them). */
export async function updateHints(
  db: Database,
  actorUserId: string,
  siteId: string,
  id: string,
  hints: HintsInput | null | undefined
) {
  return db.transaction(async (tx) => {
    const row = await questionRow(tx, siteId, id);
    const [saved] = await tx
      .update(questions)
      .set({ hints: cleanHints(hints) })
      .where(eq(questions.id, row.id))
      .returning();
    await audit(tx, {
      siteId,
      actorUserId,
      action: "speaking.hints.edited",
      entityType: "speaking_question",
      entityId: row.id,
    });
    return asAdmin(tx, saved ?? row);
  });
}

// --- What learners get: approved questions only, with approved sample answers

const forLearner = (row: Row) => ({
  translations: row.samplesStatus === "APPROVED" ? translationsOf(row, true) : [],
  raw: { voice: row.voice, samples: row.samples, samplesApproved: row.samplesStatus === "APPROVED" },
  id: row.id,
  level: row.level,
  part: partName(row.part),
  text: row.text,
  prompts: row.prompts,
  topic: row.topic,
  samples: row.samplesStatus === "APPROVED" ? row.samples : null,
  hints: row.hints,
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

// --- The sample answers read aloud (ADR 0042, update): one ElevenLabs voice reads every set's two answers

type Raw = { voice: schema.SpeakingVoice | null; samples: SpeakingSamples[] | null; samplesApproved: boolean };
const answerOf = (samples: SpeakingSamples[] | null, set: number, kind: "natural" | "academic") =>
  samples?.[set]?.[kind]?.text ?? null;

/**
 * The voice's files as links. Admins get every file (short-lived links, `stale` when its answer was edited since);
 * learners only files whose answer is unchanged and approved, on lasting links (served while they're in use).
 */
export async function voiceOf(db: Database, storage: MediaStorage, raw: Raw, learner: boolean) {
  const voice = raw.voice;
  if (!voice?.files.length || (learner && !raw.samplesApproved)) return null;
  const keys = new Map(
    (
      await db
        .select({ id: schema.mediaAssets.id, key: schema.mediaAssets.objectKey })
        .from(schema.mediaAssets)
        .where(
          inArray(
            schema.mediaAssets.id,
            voice.files.map((f) => f.assetId)
          )
        )
    ).map((a) => [a.id, a.key])
  );
  const files = voice.files.flatMap((f) => {
    const key = keys.get(f.assetId);
    const text = answerOf(raw.samples, f.set, f.kind);
    const stale = text === null || hashOf(text) !== f.textHash;
    if (!key || (learner && stale)) return [];
    const ext = key.endsWith(".wav") ? "wav" : "mp3";
    return [
      {
        set: f.set,
        kind: f.kind === "natural" ? ("NATURAL" as const) : ("ACADEMIC" as const),
        url: learner ? storage.wordUrl(f.assetId, ext) : storage.downloadUrl(key, 3600),
        durationMs: f.durationMs,
        stale,
      },
    ];
  });
  if (!files.length) return null;
  return {
    voiceId: voice.voiceId,
    voiceName: voice.voiceName,
    label: trackLabel(voice.gender, voice.accent),
    files,
  };
}

/** Starts reading every sample answer of an approved question in one voice (it costs ElevenLabs credits). */
export async function generateVoice(
  db: Database,
  catalog: VoiceCatalog,
  actorUserId: string,
  siteId: string,
  id: string,
  voiceId: string
) {
  const voice = (await catalog.voices()).find((v) => v.id === voiceId);
  if (!voice) throw invalid("That voice isn't available");
  return db.transaction(async (tx) => {
    const row = await approvedQuestion(tx, siteId, id);
    const sets = row.samples ?? [];
    if (!sets.length) throw conflict("Make the sample answers first");
    if (await isLooking(tx, siteId, voicePrefix(row.id))) throw conflict("The voice is already being made");
    const items = sets.flatMap((set, i) =>
      (["natural", "academic"] as const).map((kind) => {
        const text = set[kind].text.trim();
        if (text.length > MAX_VOICE_TEXT)
          throw invalid(`A sample answer can be read up to ${MAX_VOICE_TEXT} characters`);
        return { set: i, kind, text, textHash: hashOf(set[kind].text) };
      })
    );
    await enqueue(tx, {
      siteId,
      type: VOICE_JOB,
      idempotencyKey: `${voicePrefix(row.id)}${Date.now()}`,
      createdBy: actorUserId,
      maxAttempts: 2,
      payload: {
        questionId: row.id,
        voiceId: voice.id,
        voiceName: voice.name,
        gender: voice.gender,
        accent: voice.accent,
        modelId: SINGLE_MODEL,
        items,
      },
    });
    await audit(tx, {
      siteId,
      actorUserId,
      action: "speaking.voice.requested",
      entityType: "speaking_question",
      entityId: row.id,
      data: { voiceId: voice.id, characters: items.reduce((n, i) => n + i.text.length, 0) },
    });
    return true;
  });
}

const voiceFile = z.strictObject({
  set: z
    .number()
    .int()
    .min(0)
    .max(SETS - 1),
  kind: z.enum(["natural", "academic"]),
  objectKey: z.string().max(300),
  mimeType: z.enum(["audio/mpeg", "audio/wav"]),
  bytes: z.number().int().min(1),
  checksumSha256: z.string().max(100),
  durationMs: z.number().int().min(1).max(600_000),
});
const madeVoice = z.object({ provider: z.string().max(50), files: z.array(voiceFile).max(SETS * 2) });

/** The worker read the answers: register each file and keep them as the question's voice. */
export async function completeVoiceJob(tx: Tx, job: JobRow, raw: unknown) {
  const parsed = madeVoice.safeParse(raw);
  if (!parsed.success) throw invalid("The job's result isn't valid");
  const payload = job.payloadJson as {
    questionId: string;
    voiceId: string;
    voiceName: string;
    gender: string;
    accent: string;
    modelId: string;
    items: { set: number; kind: "natural" | "academic"; textHash: string }[];
  };
  const [row] = await tx.select().from(questions).where(eq(questions.id, payload.questionId));
  if (!row) {
    await markSucceeded(tx, job, { stale: true });
    return true;
  }
  const files: schema.SpeakingVoiceFile[] = [];
  for (const f of parsed.data.files) {
    const asked = payload.items.find((i) => i.set === f.set && i.kind === f.kind);
    if (!asked || !f.objectKey.startsWith(`${job.siteId}/speaking/`)) throw invalid("The file isn't this job's");
    const [asset] = await tx
      .insert(schema.mediaAssets)
      .values({
        siteId: job.siteId,
        objectKey: f.objectKey,
        mimeType: f.mimeType,
        bytes: f.bytes,
        checksumSha256: f.checksumSha256,
        durationMs: f.durationMs,
        status: "READY",
        source: "tts",
        createdBy: job.createdBy,
      })
      .returning({ id: schema.mediaAssets.id });
    if (asset) {
      files.push({ set: f.set, kind: f.kind, assetId: asset.id, textHash: asked.textHash, durationMs: f.durationMs });
    }
  }
  await tx
    .update(questions)
    .set({
      voice: {
        voiceId: payload.voiceId,
        voiceName: payload.voiceName,
        gender: payload.gender,
        accent: payload.accent,
        modelId: payload.modelId,
        files,
      },
    })
    .where(eq(questions.id, row.id));
  await markSucceeded(tx, job, { files: files.length, provider: parsed.data.provider });
  return true;
}

// --- The sample answers in other languages (ADR 0042, update): Qwen3-14B translates, learners see them at once

const KIND = { natural: "NATURAL", academic: "ACADEMIC" } as const;

/** The translations, in set, answer and language order; learners only get those whose answer is unchanged. */
function translationsOf(row: Row, learner: boolean) {
  const order = (t: schema.SpeakingTranslation) =>
    t.set * 100 + (t.kind === "natural" ? 0 : 10) + TRANSLATION_LOCALES.indexOf(t.locale);
  return [...(row.translations ?? [])]
    .sort((a, b) => order(a) - order(b))
    .flatMap((t) => {
      const source = answerOf(row.samples, t.set, t.kind);
      const stale = source === null || hashOf(source) !== t.sourceHash;
      return learner && stale ? [] : [{ locale: t.locale, set: t.set, kind: KIND[t.kind], text: t.text, stale }];
    });
}

function checkLocales(locales: readonly string[]): Locale[] {
  const chosen = [...new Set(locales)];
  if (!chosen.length) throw invalid("Choose at least one language");
  for (const l of chosen) {
    if (!(TRANSLATION_LOCALES as readonly string[]).includes(l)) throw invalid("Translations are in vi, fr or de");
  }
  return chosen as Locale[];
}

/** Starts translating every saved sample answer of an approved question into the chosen languages. */
export async function generateTranslations(
  db: Database,
  actorUserId: string,
  siteId: string,
  id: string,
  locales: readonly string[]
) {
  const chosen = checkLocales(locales);
  return db.transaction(async (tx) => {
    const row = await approvedQuestion(tx, siteId, id);
    const sets = row.samples ?? [];
    if (!sets.length) throw conflict("Make the sample answers first");
    if (await isLooking(tx, siteId, translatePrefix(row.id)))
      throw conflict("The answers are already being translated");
    const items = sets.flatMap((set, i) =>
      (["natural", "academic"] as const).map((kind) => ({
        set: i,
        kind,
        text: set[kind].text,
        sourceHash: hashOf(set[kind].text),
      }))
    );
    await enqueue(tx, {
      siteId,
      type: TRANSLATE_JOB,
      idempotencyKey: `${translatePrefix(row.id)}${Date.now()}`,
      createdBy: actorUserId,
      maxAttempts: 2,
      payload: { questionId: row.id, level: row.level, locales: chosen, items },
    });
    return true;
  });
}

const madeTranslation = z.strictObject({
  locale: z.enum(TRANSLATION_LOCALES),
  set: z
    .number()
    .int()
    .min(0)
    .max(SETS - 1),
  kind: z.enum(["natural", "academic"]),
  text: z.string().max(MAX_SAMPLE * 2),
});
const madeTranslations = z.object({ ai: z.boolean(), items: z.array(madeTranslation).max(SETS * 2 * 3) });

/** The worker's translations replace the question's in those languages (for answers that still read the same). */
export async function completeTranslateJob(tx: Tx, job: JobRow, raw: unknown) {
  const parsed = madeTranslations.safeParse(raw);
  if (!parsed.success) throw invalid("The job's result isn't valid");
  const payload = job.payloadJson as {
    questionId: string;
    locales: Locale[];
    items: { set: number; kind: "natural" | "academic"; sourceHash: string }[];
  };
  const [row] = await tx.select().from(questions).where(eq(questions.id, payload.questionId));
  if (!row) {
    await markSucceeded(tx, job, { stale: true });
    return true;
  }
  const made: schema.SpeakingTranslation[] = parsed.data.items.flatMap((t) => {
    const asked = payload.items.find((i) => i.set === t.set && i.kind === t.kind);
    const text = t.text.trim();
    if (!asked || !text || !payload.locales.includes(t.locale)) return [];
    return [{ locale: t.locale, set: t.set, kind: t.kind, text, sourceHash: asked.sourceHash }];
  });
  // Every asked language is replaced, so an answer that couldn't be translated doesn't keep an old translation.
  const kept = (row.translations ?? []).filter((t) => !payload.locales.includes(t.locale));
  await tx
    .update(questions)
    .set({ translations: [...kept, ...made] })
    .where(eq(questions.id, row.id));
  await markSucceeded(tx, job, { saved: made.length, ai: parsed.data.ai });
  return true;
}

/** An admin's correction of one translation; it now belongs to the answer as it reads today. */
export async function updateTranslation(
  db: Database,
  actorUserId: string,
  siteId: string,
  id: string,
  locale: string,
  set: number,
  kind: "NATURAL" | "ACADEMIC",
  text: string
) {
  const lang = checkLocales([locale])[0] ?? "vi";
  const k: "natural" | "academic" = kind === "NATURAL" ? "natural" : "academic";
  const value = text.trim().replace(/[ \t]+/g, " ");
  if (!value) throw invalid("Write the translation first");
  if (value.length > MAX_SAMPLE * 2) throw invalid(`A translation can be up to ${MAX_SAMPLE * 2} characters`);
  return db.transaction(async (tx) => {
    const row = await approvedQuestion(tx, siteId, id);
    const source = answerOf(row.samples, set, k);
    if (source === null) throw notFound("Sample answer");
    const next = [
      ...(row.translations ?? []).filter((t) => !(t.locale === lang && t.set === set && t.kind === k)),
      { locale: lang, set, kind: k, text: value, sourceHash: hashOf(source) },
    ];
    await tx.update(questions).set({ translations: next }).where(eq(questions.id, row.id));
    await audit(tx, {
      siteId,
      actorUserId,
      action: "speaking.translation.edited",
      entityType: "speaking_question",
      entityId: row.id,
      data: { locale: lang, set, kind: k },
    });
    return question(tx, siteId, row.id);
  });
}
