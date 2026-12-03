import { schema, type Database } from "@english/database";
import { and, count, desc, eq, inArray, isNull, like, notInArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { conflict, invalid, notFound, translateDbErrors } from "../../errors";
import { audit } from "../audit";
import { enqueue, markSucceeded, type JobRow } from "../jobs/service";
import { isLooking } from "../lexicon/suggestions";
import { hinted, hintLanguage, HINT_LANGUAGES, MAX_QUESTION_CHARS, questionLevel, type HintLanguage } from "./service";
import { NOT_AN_EXAM, refersToExam } from "./exam";
import { mostSimilar } from "./similar";

type WritingHintsJson = schema.WritingHintsJson;
type WritingSamples = schema.WritingSamples;
export type WritingAuto = schema.WritingAuto;

/**
 * The writing bank (ADR 0027). An admin asks the local language model for questions at a level; they arrive as
 * drafts, which the admin edits, approves, rejects or archives. Inside an approved question the admin asks for hints
 * (one language at a time) and for natural and academic sample answers, and approves those too. Learners get a
 * random approved question with its approved hints and samples at once; when a level has none, the website makes
 * one live as before. Only owners and admins can see or change the bank.
 *
 * Questions can be made with "auto" options: hints in some languages and sample answers, made when the question is
 * approved (no AI time on rejected ones), and optionally approved without a check. A new question that rewords one
 * the level already has is kept but flagged (`similarTo`) for the admin to judge; exact repeats are refused.
 */
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
const { writingQuestions: questions, writingQuestionHints: hintRows } = schema;

export const QUESTIONS_JOB = "writing.questions";
export const HINTS_JOB = "writing.hints";
export const SAMPLES_JOB = "writing.samples";
export const BANK_LEVELS = ["A2", "B1", "B2", "C1"] as const;
export type BankLevel = (typeof BANK_LEVELS)[number];
export type QuestionStatus = "DRAFT" | "APPROVED" | "ARCHIVED";
export const MAX_BATCH = 10;
const MAX_TOPIC = 60;
const MAX_SAMPLE = 3000;
/** Every question in the level is checked for repeats; a bound, far above any bank this site will have. */
const LEVEL_POOL = 2000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tidy = (s: string) => s.replace(/\s+/g, " ").trim();
/** Lower case, single spaces, no end punctuation: "What's  yours?" and "what's yours" are the same question. */
export const normalize = (s: string) =>
  tidy(s)
    .toLowerCase()
    .replace(/[\s?.!]+$/u, "");

const questionsKey = () => `writing-questions:${Date.now()}`;
const hintsPrefix = (id: string, locale?: string) => `writing-hints:${id}:${locale ? `${locale}:` : ""}`;
const samplesPrefix = (id: string) => `writing-samples:${id}:`;

function checkLevel(level: string): BankLevel {
  if (!(BANK_LEVELS as readonly string[]).includes(level))
    throw invalid("The bank has questions for A2, B1, B2 and C1");
  return level as BankLevel;
}

function checkLocale(locale: string): HintLanguage {
  if (!(HINT_LANGUAGES as readonly string[]).includes(locale)) throw invalid("Hints are in vi, fr or de");
  return locale as HintLanguage;
}

function cleanQuestion(text: string): string {
  const q = tidy(text);
  if (!q) throw invalid("Write the question first");
  if (q.length > MAX_QUESTION_CHARS) throw invalid(`A question can be up to ${MAX_QUESTION_CHARS} characters`);
  if (refersToExam(q)) throw invalid(NOT_AN_EXAM);
  return q;
}

function cleanTopic(topic: string | null | undefined): string | null {
  const t = tidy(topic ?? "");
  if (t.length > MAX_TOPIC) throw invalid(`A topic can be up to ${MAX_TOPIC} characters`);
  return t || null;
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

/** The latest job whose key starts with `prefix`. */
async function latestJob(db: Database | Tx, siteId: string, prefix: string) {
  const [job] = await db
    .select({ status: schema.jobs.status, resultJson: schema.jobs.resultJson })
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

type Row = typeof questions.$inferSelect;

/** The questions each row looks like, as admins see them. */
async function similarOf(db: Database | Tx, rows: readonly Row[]) {
  const ids = [...new Set(rows.flatMap((r) => (r.similarToId ? [r.similarToId] : [])))];
  const found = ids.length
    ? await db
        .select({ id: questions.id, text: questions.text, status: questions.status })
        .from(questions)
        .where(inArray(questions.id, ids))
    : [];
  return (r: Row) => {
    const match = found.find((f) => f.id === r.similarToId);
    return match ? { ...match, status: match.status as QuestionStatus, similarity: r.similarity ?? 0 } : null;
  };
}

/** The level's other questions (every status), oldest first, for repeats. */
async function levelPool(db: Database | Tx, siteId: string, level: BankLevel, except?: string) {
  const rows = await db
    .select({ id: questions.id, text: questions.text, normalized: questions.normalized })
    .from(questions)
    .where(and(eq(questions.siteId, siteId), eq(questions.level, level)))
    .orderBy(desc(questions.createdAt))
    .limit(LEVEL_POOL);
  return rows.filter((r) => r.id !== except).reverse();
}

// --- What admins see

/** The list's filters: a level, a status, and questions with no hints in some languages, or no sample answers yet. */
export type BankFilter = {
  level?: string | null;
  status?: QuestionStatus | null;
  /** Questions missing hints (none made, drafted or approved) in any of these languages. */
  noHintsIn?: readonly string[] | null;
  /** No sample answers made at all. */
  noSamples?: boolean | null;
};

/** The questions with a hints or samples job waiting or running, from the jobs' keys. */
async function busyQuestions(db: Database | Tx, siteId: string) {
  const busy = await db
    .select({ key: schema.jobs.idempotencyKey })
    .from(schema.jobs)
    .where(
      and(
        eq(schema.jobs.siteId, siteId),
        inArray(schema.jobs.status, ["QUEUED", "RUNNING"]),
        inArray(schema.jobs.type, [HINTS_JOB, SAMPLES_JOB])
      )
    );
  return new Set(busy.map((b) => b.key.split(":")[1] ?? ""));
}

export async function overview(db: Database, siteId: string, filter: BankFilter = {}) {
  const { level, status, noHintsIn, noSamples } = filter;
  const missingIn = (noHintsIn ?? []).map(checkLocale);
  const job = await latestJob(db, siteId, "writing-questions:");
  const state = stateOf(job);
  const counts = await db
    .select({ level: questions.level, status: questions.status, count: count() })
    .from(questions)
    .where(eq(questions.siteId, siteId))
    .groupBy(questions.level, questions.status);
  // What the level's approved questions are missing, for the filter's counts.
  const noHintsInLang = (l: string) =>
    // Written out in full: in a select list Drizzle leaves column names unqualified, and "id" would mean the hint's.
    sql<number>`count(*) filter (where not exists (select 1 from writing_question_hints h
      where h.question_id = writing_questions.id and h.locale = ${l}))`.mapWith(Number);
  const [missing] = await db
    .select({
      vi: noHintsInLang("vi"),
      fr: noHintsInLang("fr"),
      de: noHintsInLang("de"),
      samples: sql<number>`count(*) filter (where ${questions.samples} is null)`.mapWith(Number),
    })
    .from(questions)
    .where(
      and(
        eq(questions.siteId, siteId),
        eq(questions.status, "APPROVED"),
        level ? eq(questions.level, checkLevel(level)) : undefined
      )
    );
  const rows = await db
    .select()
    .from(questions)
    .where(
      and(
        eq(questions.siteId, siteId),
        level ? eq(questions.level, checkLevel(level)) : undefined,
        status ? eq(questions.status, status) : undefined,
        missingIn.length
          ? or(
              ...missingIn.map(
                (l) =>
                  sql`not exists (select 1 from ${hintRows} where ${hintRows.questionId} = ${questions.id} and ${hintRows.locale} = ${l})`
              )
            )
          : undefined,
        noSamples ? isNull(questions.samples) : undefined
      )
    )
    .orderBy(desc(questions.createdAt), questions.text)
    .limit(200);
  const kept = rows.length
    ? await db
        .select({ questionId: hintRows.questionId, locale: hintRows.locale, status: hintRows.status })
        .from(hintRows)
        .where(
          inArray(
            hintRows.questionId,
            rows.map((r) => r.id)
          )
        )
    : [];
  const localesOf = (id: string, st: string) =>
    HINT_LANGUAGES.filter((l) => kept.some((k) => k.questionId === id && k.locale === l && k.status === st));
  const busy = await busyQuestions(db, siteId);
  const similarTo = await similarOf(db, rows);
  return {
    state,
    error: state === "FAILED" ? "The local AI couldn't make the questions. Check it's running, then try again." : null,
    counts: counts.map((c) => ({ ...c, status: c.status as QuestionStatus })),
    missing: missing ?? { vi: 0, fr: 0, de: 0, samples: 0 },
    questions: rows.map((r) => ({
      ...r,
      similarTo: similarTo(r),
      status: r.status as QuestionStatus,
      samplesStatus: r.samplesStatus as "DRAFT" | "APPROVED" | null,
      hintLocales: localesOf(r.id, "APPROVED"),
      draftHintLocales: localesOf(r.id, "DRAFT"),
      working: busy.has(r.id),
    })),
  };
}

/** One question for its admin page: its hints in every language and its sample answers, with the jobs' states. */
export async function question(db: Database | Tx, siteId: string, id: string) {
  const row = await questionRow(db, siteId, id);
  const kept = await db.select().from(hintRows).where(eq(hintRows.questionId, row.id));
  const hints = await Promise.all(
    HINT_LANGUAGES.map(async (locale) => {
      const h = kept.find((k) => k.locale === locale);
      return {
        locale,
        state: stateOf(await latestJob(db, siteId, hintsPrefix(row.id, locale))),
        status: (h?.status ?? null) as "DRAFT" | "APPROVED" | null,
        hints: h?.hints ?? null,
      };
    })
  );
  return {
    ...row,
    similarTo: (await similarOf(db, [row]))(row),
    status: row.status as QuestionStatus,
    hints,
    samplesState: stateOf(await latestJob(db, siteId, samplesPrefix(row.id))),
    samplesStatus: row.samplesStatus as "DRAFT" | "APPROVED" | null,
  };
}

// --- Asking the model (the worker does the work, ADR 0007)

/** The auto options, checked: null when nothing is to be made. */
export function cleanAuto(auto: WritingAuto | null | undefined): WritingAuto | null {
  if (!auto) return null;
  const hintLocales = HINT_LANGUAGES.filter((l) => auto.hintLocales.includes(l));
  if (auto.hintLocales.some((l) => !(HINT_LANGUAGES as readonly string[]).includes(l))) {
    throw invalid("Hints are in vi, fr or de");
  }
  if (!hintLocales.length && !auto.samples) return null;
  return { hintLocales, samples: auto.samples, approve: auto.approve };
}

/**
 * Up to MAX_BATCH new draft questions for a level. The worker gets every question the level has, so it can avoid
 * repeating them (the model itself is shown the latest). `auto`: what to make for each when it's approved.
 */
export async function generateQuestions(
  db: Database,
  actorUserId: string,
  siteId: string,
  level: string,
  howMany: number,
  topic?: string | null,
  auto?: WritingAuto | null
) {
  const lvl = checkLevel(level);
  if (!Number.isInteger(howMany) || howMany < 1 || howMany > MAX_BATCH) {
    throw invalid(`Ask for 1 to ${MAX_BATCH} questions at a time`);
  }
  const subject = cleanTopic(topic);
  const options = cleanAuto(auto);
  return db.transaction(async (tx) => {
    if (await isLooking(tx, siteId, "writing-questions:")) throw conflict("Questions are already being made");
    const pool = await levelPool(tx, siteId, lvl);
    await enqueue(tx, {
      siteId,
      type: QUESTIONS_JOB,
      idempotencyKey: questionsKey(),
      createdBy: actorUserId,
      maxAttempts: 2,
      payload: { level: lvl, count: howMany, topic: subject, avoid: pool.map((r) => r.text), auto: options },
    });
    return true;
  });
}

async function approvedQuestion(tx: Tx, siteId: string, id: string) {
  const row = await questionRow(tx, siteId, id);
  if (row.status !== "APPROVED") throw conflict("Approve the question first");
  return row;
}

/** `approve`: the hints go live as soon as they're made (an auto option), instead of waiting for a check. */
const queueHints = (tx: Tx, row: Row, lang: HintLanguage, actorUserId: string, approve = false) =>
  enqueue(tx, {
    siteId: row.siteId,
    type: HINTS_JOB,
    idempotencyKey: `${hintsPrefix(row.id, lang)}${Date.now()}`,
    createdBy: actorUserId,
    maxAttempts: 2,
    payload: { questionId: row.id, question: row.text, level: row.level, locale: lang, approve },
  });

const queueSamples = (tx: Tx, row: Row, actorUserId: string, approve = false) =>
  enqueue(tx, {
    siteId: row.siteId,
    type: SAMPLES_JOB,
    idempotencyKey: `${samplesPrefix(row.id)}${Date.now()}`,
    createdBy: actorUserId,
    maxAttempts: 2,
    payload: { questionId: row.id, question: row.text, level: row.level, approve },
  });

export async function generateHints(db: Database, actorUserId: string, siteId: string, id: string, locale: string) {
  const lang = checkLocale(locale);
  return db.transaction(async (tx) => {
    const row = await approvedQuestion(tx, siteId, id);
    if (await isLooking(tx, siteId, hintsPrefix(row.id, lang))) throw conflict("These hints are already being made");
    await queueHints(tx, row, lang, actorUserId);
    return true;
  });
}

export async function generateSamples(db: Database, actorUserId: string, siteId: string, id: string) {
  return db.transaction(async (tx) => {
    const row = await approvedQuestion(tx, siteId, id);
    if (await isLooking(tx, siteId, samplesPrefix(row.id))) throw conflict("Sample answers are already being made");
    await queueSamples(tx, row, actorUserId);
    return true;
  });
}

/** On approval: the auto options' hints and samples that the question doesn't have yet (and aren't being made). */
async function queueAuto(tx: Tx, row: Row, actorUserId: string) {
  const auto = row.auto;
  if (!auto) return;
  const have = await tx.select({ locale: hintRows.locale }).from(hintRows).where(eq(hintRows.questionId, row.id));
  for (const lang of auto.hintLocales as HintLanguage[]) {
    if (have.some((h) => h.locale === lang) || (await isLooking(tx, row.siteId, hintsPrefix(row.id, lang)))) continue;
    await queueHints(tx, row, lang, actorUserId, auto.approve);
  }
  if (auto.samples && !row.samples && !(await isLooking(tx, row.siteId, samplesPrefix(row.id)))) {
    await queueSamples(tx, row, actorUserId, auto.approve);
  }
}

// --- The worker's results

const madeQuestions = z.strictObject({ ai: z.boolean(), questions: z.array(z.string().max(1000)).max(50) });
const sample = z.object({ text: z.string().max(MAX_SAMPLE), note: z.string().max(500) });
const madeSamples = z.object({ natural: sample, academic: sample });

/**
 * New questions are saved as drafts, checked against every question the level has now (in any state) and each other:
 * an exact repeat is skipped, a rewording is kept and flagged with the question it looks like.
 */
export async function completeQuestionsJob(tx: Tx, job: JobRow, raw: unknown) {
  const parsed = madeQuestions.safeParse(raw);
  if (!parsed.success) throw invalid("The job's result isn't valid");
  const payload = job.payloadJson as { level: BankLevel; topic: string | null; auto?: WritingAuto | null };
  const pool = await levelPool(tx, job.siteId, payload.level);
  let added = 0;
  let flagged = 0;
  for (const q of parsed.data.questions) {
    const text = tidy(q);
    const normalized = normalize(text);
    // Exact repeats, and anything naming a real exam or using its instructions, aren't saved.
    if (
      !text ||
      text.length > MAX_QUESTION_CHARS ||
      !normalized ||
      refersToExam(text) ||
      pool.some((p) => p.normalized === normalized)
    ) {
      continue;
    }
    const near = mostSimilar(text, pool);
    const [row] = await tx
      .insert(questions)
      .values({
        siteId: job.siteId,
        level: payload.level,
        text,
        normalized,
        topic: payload.topic,
        auto: payload.auto ?? null,
        similarToId: near?.match.id ?? null,
        similarity: near?.similarity ?? null,
        createdBy: job.createdBy,
      })
      .onConflictDoNothing()
      .returning({ id: questions.id });
    if (!row) continue;
    pool.push({ id: row.id, text, normalized });
    added++;
    if (near) flagged++;
  }
  await markSucceeded(tx, job, { added, similar: flagged, ai: parsed.data.ai });
  return true;
}

/** Drafted hints replace the language's hints (approved ones too: the admin asked for new ones). */
export async function completeHintsJob(tx: Tx, job: JobRow, raw: unknown) {
  const parsed = hinted.safeParse(raw);
  if (!parsed.success) throw invalid("The job's result isn't valid");
  const payload = job.payloadJson as { questionId: string; question: string; locale: HintLanguage };
  const [row] = await tx.select().from(questions).where(eq(questions.id, payload.questionId));
  // Gone, or its text was changed since: these hints were for another question.
  if (!row || row.text !== payload.question) {
    await markSucceeded(tx, job, { stale: true });
    return true;
  }
  // Auto-approved (an option chosen when the question was made) when they pass the same checks as an admin's edit.
  let hints: WritingHintsJson = parsed.data;
  let approved = false;
  if ((job.payloadJson as { approve?: boolean }).approve) {
    try {
      hints = cleanHints(parsed.data);
      approved = true;
    } catch {
      approved = false; // left as a draft for the admin
    }
  }
  const decided = approved
    ? { status: "APPROVED", decidedBy: job.createdBy, decidedAt: new Date() }
    : { status: "DRAFT", decidedBy: null, decidedAt: null };
  await tx
    .insert(hintRows)
    .values({ siteId: row.siteId, questionId: row.id, locale: payload.locale, hints, ...decided })
    .onConflictDoUpdate({ target: [hintRows.questionId, hintRows.locale], set: { hints, ...decided } });
  if (approved) {
    await audit(tx, {
      siteId: row.siteId,
      actorUserId: job.createdBy,
      action: "writing.hints.auto_approved",
      entityType: "writing_question",
      entityId: row.id,
      data: { locale: payload.locale },
    });
  }
  await markSucceeded(tx, job, { saved: true, approved });
  return true;
}

export async function completeSamplesJob(tx: Tx, job: JobRow, raw: unknown) {
  const parsed = madeSamples.safeParse(raw);
  if (!parsed.success || !tidy(parsed.data.natural.text) || !tidy(parsed.data.academic.text)) {
    throw invalid("The job's result isn't valid");
  }
  const payload = job.payloadJson as { questionId: string; question: string };
  const [row] = await tx.select().from(questions).where(eq(questions.id, payload.questionId));
  if (!row || row.text !== payload.question) {
    await markSucceeded(tx, job, { stale: true });
    return true;
  }
  const approved = Boolean((job.payloadJson as { approve?: boolean }).approve);
  await tx
    .update(questions)
    .set({ samples: parsed.data, samplesStatus: approved ? "APPROVED" : "DRAFT" })
    .where(eq(questions.id, row.id));
  if (approved) {
    await audit(tx, {
      siteId: row.siteId,
      actorUserId: job.createdBy,
      action: "writing.samples.auto_approved",
      entityType: "writing_question",
      entityId: row.id,
    });
  }
  await markSucceeded(tx, job, { saved: true, approved });
  return true;
}

// --- Admins' decisions

export async function updateQuestion(
  db: Database,
  actorUserId: string,
  siteId: string,
  id: string,
  text: string,
  topic?: string | null
) {
  const q = cleanQuestion(text);
  const subject = cleanTopic(topic);
  return translateDbErrors(
    () =>
      db.transaction(async (tx) => {
        const row = await questionRow(tx, siteId, id);
        // The wording changed: what it looks like is worked out again.
        const near = mostSimilar(q, await levelPool(tx, siteId, row.level as BankLevel, row.id));
        await tx
          .update(questions)
          .set({
            text: q,
            normalized: normalize(q),
            topic: subject,
            similarToId: near?.match.id ?? null,
            similarity: near?.similarity ?? null,
          })
          .where(eq(questions.id, row.id));
        await audit(tx, {
          siteId,
          actorUserId,
          action: "writing.question.edited",
          entityType: "writing_question",
          entityId: row.id,
        });
        return question(tx, siteId, row.id);
      }),
    { unique: "The bank already has this question for this level" }
  );
}

async function applyStatus(tx: Tx, row: Row, status: QuestionStatus, actorUserId: string) {
  await tx
    .update(questions)
    .set({ status, decidedBy: actorUserId, decidedAt: new Date() })
    .where(eq(questions.id, row.id));
  await audit(tx, {
    siteId: row.siteId,
    actorUserId,
    action: `writing.question.${status.toLowerCase()}`,
    entityType: "writing_question",
    entityId: row.id,
  });
  // Approving starts the hints and samples it was made with (made only now, so rejected ones cost no AI time).
  if (status === "APPROVED" && row.status !== "APPROVED") await queueAuto(tx, row, actorUserId);
}

export async function setStatus(db: Database, actorUserId: string, siteId: string, id: string, status: QuestionStatus) {
  return db.transaction(async (tx) => {
    const row = await questionRow(tx, siteId, id);
    await applyStatus(tx, row, status, actorUserId);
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
      action: "writing.question.rejected",
      entityType: "writing_question",
      entityId: row.id,
      data: { level: row.level },
    });
    return true;
  });
}

const line = (s: string, max: number, what: string) => {
  const t = tidy(s);
  if (t.length > max) throw invalid(`${what} can be up to ${max} characters`);
  return t;
};

/** The admin's hints, tidied: empty rows are dropped, but there must be ideas and a starter. */
export function cleanHints(input: WritingHintsJson): WritingHintsJson {
  const ideas = input.ideas.map((i) => line(i, 300, "An idea")).filter(Boolean);
  const words = input.words
    .map((w) => ({ text: line(w.text, 300, "A word"), translation: line(w.translation, 400, "A translation") }))
    .filter((w) => w.text);
  const structures = input.structures
    .map((s) => ({
      pattern: line(s.pattern, 200, "A pattern"),
      example: line(s.example, 400, "An example"),
      translation: line(s.translation, 500, "A translation"),
    }))
    .filter((s) => s.pattern && s.example);
  const starter = {
    text: line(input.starter.text, 300, "The starter"),
    translation: line(input.starter.translation, 400, "A translation"),
  };
  if (!ideas.length || ideas.length > 5) throw invalid("Give 1 to 5 ideas");
  if (words.length > 12) throw invalid("Give up to 12 words and phrases");
  if (structures.length > 6) throw invalid("Give up to 6 sentence structures");
  if (!starter.text) throw invalid("Write a starter");
  const all = [
    ...ideas,
    ...words.map((w) => w.text),
    ...structures.flatMap((s) => [s.pattern, s.example]),
    starter.text,
  ];
  if (all.some(refersToExam)) throw invalid(NOT_AN_EXAM);
  return { ideas, words, structures, starter };
}

export async function approveHints(
  db: Database,
  actorUserId: string,
  siteId: string,
  id: string,
  locale: string,
  input: WritingHintsJson
) {
  const lang = checkLocale(locale);
  const hints = cleanHints(input);
  return db.transaction(async (tx) => {
    const row = await approvedQuestion(tx, siteId, id);
    const decided = { hints, status: "APPROVED", decidedBy: actorUserId, decidedAt: new Date() };
    await tx
      .insert(hintRows)
      .values({ siteId, questionId: row.id, locale: lang, ...decided })
      .onConflictDoUpdate({ target: [hintRows.questionId, hintRows.locale], set: decided });
    await audit(tx, {
      siteId,
      actorUserId,
      action: "writing.hints.approved",
      entityType: "writing_question",
      entityId: row.id,
      data: { locale: lang },
    });
    return question(tx, siteId, row.id);
  });
}

/** Sample answers as an admin may approve them: both written, not too long, no real exams. */
function cleanSamples(input: WritingSamples): WritingSamples {
  const one = (s: { text: string; note: string }, what: string) => {
    const text = s.text.trim().replace(/[ \t]+/g, " ");
    if (!text) throw invalid(`Write the ${what} sample answer`);
    if (text.length > MAX_SAMPLE) throw invalid(`A sample answer can be up to ${MAX_SAMPLE} characters`);
    if (refersToExam(text)) throw invalid(NOT_AN_EXAM);
    return { text, note: line(s.note, 300, "A note") };
  };
  return { natural: one(input.natural, "natural"), academic: one(input.academic, "academic") };
}

export async function approveSamples(
  db: Database,
  actorUserId: string,
  siteId: string,
  id: string,
  input: WritingSamples
) {
  const samples = cleanSamples(input);
  return db.transaction(async (tx) => {
    const row = await approvedQuestion(tx, siteId, id);
    await tx
      .update(questions)
      .set({ samples, samplesStatus: "APPROVED" }) // who approved them is in the audit log
      .where(eq(questions.id, row.id));
    await audit(tx, {
      siteId,
      actorUserId,
      action: "writing.samples.approved",
      entityType: "writing_question",
      entityId: row.id,
    });
    return question(tx, siteId, row.id);
  });
}

// --- What learners get: approved questions only, with approved hints and samples

async function forLearner(db: Database, row: typeof questions.$inferSelect, language: HintLanguage) {
  const [h] = await db
    .select({ hints: hintRows.hints })
    .from(hintRows)
    .where(and(eq(hintRows.questionId, row.id), eq(hintRows.locale, language), eq(hintRows.status, "APPROVED")));
  return {
    id: row.id,
    level: row.level,
    text: row.text,
    topic: row.topic,
    hints: h?.hints ?? null,
    samples: row.samplesStatus === "APPROVED" ? row.samples : null,
  };
}

/** A random approved question for the level, not one of `exclude` unless there's nothing else; null when none. */
export async function randomQuestion(
  db: Database,
  siteId: string,
  level: string,
  language: string | null | undefined,
  exclude: readonly string[] | null | undefined
) {
  const lvl = questionLevel(level);
  const lang = hintLanguage(language);
  const skip = (exclude ?? []).filter((id) => UUID.test(id)).slice(0, 200);
  const pick = (avoid: string[]) =>
    db
      .select()
      .from(questions)
      .where(
        and(
          eq(questions.siteId, siteId),
          eq(questions.level, lvl),
          eq(questions.status, "APPROVED"),
          avoid.length ? notInArray(questions.id, avoid) : undefined
        )
      )
      .orderBy(sql`random()`)
      .limit(1);
  let [row] = await pick(skip);
  if (!row && skip.length) [row] = await pick([]);
  return row ? forLearner(db, row, lang) : null;
}

export async function questionById(db: Database, siteId: string, id: string, language: string | null | undefined) {
  const lang = hintLanguage(language);
  if (!UUID.test(id)) return null;
  const [row] = await db
    .select()
    .from(questions)
    .where(and(eq(questions.siteId, siteId), eq(questions.id, id), eq(questions.status, "APPROVED")));
  return row ? forLearner(db, row, lang) : null;
}

export async function listQuestions(db: Database, siteId: string, level: string) {
  return db
    .select({ id: questions.id, text: questions.text, topic: questions.topic })
    .from(questions)
    .where(
      and(eq(questions.siteId, siteId), eq(questions.level, questionLevel(level)), eq(questions.status, "APPROVED"))
    )
    .orderBy(questions.topic, questions.text)
    .limit(200);
}

// --- Batch actions on chosen questions (the list's tick boxes)

export const BATCH_ACTIONS = [
  "APPROVE",
  "ARCHIVE",
  "DRAFT",
  "DELETE",
  "MAKE_HINTS",
  "MAKE_SAMPLES",
  "APPROVE_HINTS",
  "APPROVE_SAMPLES",
] as const;
export type BatchAction = (typeof BATCH_ACTIONS)[number];
export const MAX_BATCH_QUESTIONS = 200;

/**
 * One action on many questions, in one transaction. Questions it doesn't apply to are skipped and counted, never an
 * error: only drafts and archived ones can be deleted (archive an approved one first); hints and samples are made and
 * approved for approved questions only, and "make" only fills gaps (not where they exist or are being made). Hints and
 * samples made in a batch are approved automatically when they arrive; any that fail an admin's checks stay drafts.
 */
export async function batch(
  db: Database,
  actorUserId: string,
  siteId: string,
  ids: readonly string[],
  action: BatchAction,
  locales?: readonly string[] | null
) {
  const chosen = [...new Set(ids)].filter((id) => UUID.test(id));
  if (!chosen.length || ids.length > MAX_BATCH_QUESTIONS) {
    throw invalid(`Choose 1 to ${MAX_BATCH_QUESTIONS} questions`);
  }
  const langs = (locales ?? []).map(checkLocale);
  if (action === "MAKE_HINTS" && !langs.length) throw invalid("Choose the hint languages");
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(questions)
      .where(and(eq(questions.siteId, siteId), inArray(questions.id, chosen)));
    const busy = await busyQuestions(tx, siteId);
    const hints = await tx
      .select()
      .from(hintRows)
      .where(
        inArray(
          hintRows.questionId,
          rows.map((r) => r.id)
        )
      );
    let changed = 0;
    for (const row of rows) {
      const approved = row.status === "APPROVED";
      const its = hints.filter((h) => h.questionId === row.id);
      if (action === "APPROVE" || action === "ARCHIVE" || action === "DRAFT") {
        const status = action === "APPROVE" ? "APPROVED" : action === "ARCHIVE" ? "ARCHIVED" : "DRAFT";
        if (row.status === status) continue;
        await applyStatus(tx, row, status, actorUserId);
      } else if (action === "DELETE") {
        if (approved) continue;
        await tx.delete(questions).where(eq(questions.id, row.id));
        await audit(tx, {
          siteId,
          actorUserId,
          action: "writing.question.rejected",
          entityType: "writing_question",
          entityId: row.id,
          data: { level: row.level, batch: true },
        });
      } else if (action === "MAKE_HINTS") {
        // Not while hints or samples are already being made for it; only the languages it has none in.
        const missing = langs.filter((l) => !its.some((h) => h.locale === l));
        if (!approved || busy.has(row.id) || !missing.length) continue;
        // Batch-made hints and samples are approved as they arrive (if they pass the checks), the owner's choice.
        for (const l of missing) await queueHints(tx, row, l, actorUserId, true);
      } else if (action === "MAKE_SAMPLES") {
        if (!approved || row.samples || busy.has(row.id)) continue;
        await queueSamples(tx, row, actorUserId, true);
      } else if (action === "APPROVE_HINTS") {
        const drafts = its.filter(
          (h) => h.status === "DRAFT" && (!langs.length || langs.includes(h.locale as HintLanguage))
        );
        let done = false;
        for (const h of approved ? drafts : []) {
          let clean: WritingHintsJson;
          try {
            clean = cleanHints(h.hints);
          } catch {
            continue; // fails a check: left for the admin to fix on the question's page
          }
          await tx
            .update(hintRows)
            .set({ hints: clean, status: "APPROVED", decidedBy: actorUserId, decidedAt: new Date() })
            .where(eq(hintRows.id, h.id));
          done = true;
        }
        if (!done) continue;
        await audit(tx, {
          siteId,
          actorUserId,
          action: "writing.hints.approved",
          entityType: "writing_question",
          entityId: row.id,
          data: { batch: true },
        });
      } else if (action === "APPROVE_SAMPLES") {
        if (!approved || row.samplesStatus !== "DRAFT" || !row.samples) continue;
        let clean: WritingSamples;
        try {
          clean = cleanSamples(row.samples);
        } catch {
          continue;
        }
        await tx.update(questions).set({ samples: clean, samplesStatus: "APPROVED" }).where(eq(questions.id, row.id));
        await audit(tx, {
          siteId,
          actorUserId,
          action: "writing.samples.approved",
          entityType: "writing_question",
          entityId: row.id,
          data: { batch: true },
        });
      }
      changed++;
    }
    return { changed, skipped: chosen.length - changed };
  });
}
