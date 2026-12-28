import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  check,
  foreignKey,
  index,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { cefrLevel, createdAt, id, updatedAt } from "./common";
import { sites, users } from "./identity";

/** A model answer to a bank question, and what makes it natural or academic. */
export type WritingSample = { text: string; note: string };
export type WritingSamples = { natural: WritingSample; academic: WritingSample };

/** Help for a learner with no ideas (ADR 0026): the same shape the writing service returns. */
export type WritingHintsJson = {
  ideas: string[];
  words: { text: string; translation: string }[];
  structures: { pattern: string; example: string; translation: string }[];
  starter: { text: string; translation: string };
};

/**
 * What to make for a question once it's approved, chosen when it was made (ADR 0027): hints in these languages,
 * sample answers, and whether they go live without an admin's check.
 */
export type WritingAuto = { hintLocales: string[]; samples: boolean; approve: boolean };

/**
 * The writing bank (ADR 0027): questions for the Writing check's "Answer a question" mode, one level each (A2–C1).
 * The local language model drafts them (DRAFT); an admin edits and approves them (APPROVED) or puts them away
 * (ARCHIVED). Learners only ever get approved ones. An approved question can then have sample answers (natural and
 * academic) drafted and approved here too. `normalized` (lower case, single spaces, no end punctuation) stops the
 * same question being saved twice for a level.
 */
export const writingQuestions = pgTable(
  "writing_questions",
  {
    id: id(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    level: cefrLevel().notNull(),
    text: text().notNull(),
    normalized: text().notNull(),
    topic: text(),
    /** DRAFT (made by the model, waiting for an admin), APPROVED (learners get it) or ARCHIVED. */
    status: text().notNull().default("DRAFT"),
    samples: jsonb().$type<WritingSamples>(),
    /** DRAFT or APPROVED once sample answers exist. */
    samplesStatus: text(),
    /** Hints and samples to make automatically when it's approved; null when none were asked for. */
    auto: jsonb().$type<WritingAuto>(),
    /**
     * The most similar question already in the level when this one was made or edited (a rewording, not an exact
     * copy: those are refused), for the admin to judge; `similarity` is how close, 0 to 1.
     */
    similarToId: uuid().references((): AnyPgColumn => writingQuestions.id, { onDelete: "set null" }),
    similarity: real(),
    createdBy: uuid().references(() => users.id, { onDelete: "set null" }),
    decidedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("writing_questions_id_site").on(t.id, t.siteId),
    unique("writing_questions_text").on(t.siteId, t.level, t.normalized),
    index("writing_questions_pick").on(t.siteId, t.level, t.status),
    check("writing_questions_status", sql`${t.status} in ('DRAFT', 'APPROVED', 'ARCHIVED')`),
    check("writing_questions_level", sql`${t.level} in ('A2', 'B1', 'B2', 'C1')`),
    check("writing_questions_text_length", sql`length(${t.text}) between 1 and 300`),
    check(
      "writing_questions_samples_status",
      sql`${t.samplesStatus} is null or ${t.samplesStatus} in ('DRAFT', 'APPROVED')`
    ),
  ]
);

/**
 * A bank question's hints in one language (vi, fr or de): drafted by the model for an approved question when an
 * admin asks, then edited and approved. Learners get approved hints at once; otherwise they're made live.
 */
export const writingQuestionHints = pgTable(
  "writing_question_hints",
  {
    id: id(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    questionId: uuid().notNull(),
    locale: text().notNull(),
    hints: jsonb().$type<WritingHintsJson>().notNull(),
    status: text().notNull().default("DRAFT"),
    decidedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({
      name: "writing_question_hints_question_fk",
      columns: [t.questionId, t.siteId],
      foreignColumns: [writingQuestions.id, writingQuestions.siteId],
    }).onDelete("cascade"),
    unique("writing_question_hints_language").on(t.questionId, t.locale),
    check("writing_question_hints_status", sql`${t.status} in ('DRAFT', 'APPROVED')`),
    check("writing_question_hints_locale", sql`${t.locale} in ('vi', 'fr', 'de')`),
  ]
);

/**
 * The sentence bank (ADR 0048): prompts for the Writing check's "Build a sentence" mode, key words split by slashes
 * ("Who / greet / new hires / Monday morning?") with a model answer, at a level (A1–C2) and on a topic. The local
 * language model drafts them (DRAFT); an admin edits and approves them (APPROVED) or puts them away (ARCHIVED).
 * Learners get random approved ones; when a level and topic have none, the AI writes them live. `normalized` stops
 * the same prompt being saved twice for a level.
 */
export const sentencePrompts = pgTable(
  "sentence_prompts",
  {
    id: id(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    level: cefrLevel().notNull(),
    /** daily-life, work, travel, food, study, health or shopping. */
    topic: text().notNull(),
    prompt: text().notNull(),
    normalized: text().notNull(),
    answer: text().notNull(),
    status: text().notNull().default("DRAFT"),
    createdBy: uuid().references(() => users.id, { onDelete: "set null" }),
    decidedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("sentence_prompts_text").on(t.siteId, t.level, t.normalized),
    index("sentence_prompts_pick").on(t.siteId, t.level, t.topic, t.status),
    check("sentence_prompts_status", sql`${t.status} in ('DRAFT', 'APPROVED', 'ARCHIVED')`),
    check(
      "sentence_prompts_topic",
      sql`${t.topic} in ('daily-life', 'work', 'travel', 'food', 'study', 'health', 'shopping')`
    ),
    check("sentence_prompts_prompt_length", sql`length(${t.prompt}) between 1 and 200`),
    check("sentence_prompts_answer_length", sql`length(${t.answer}) between 1 and 400`),
  ]
);
