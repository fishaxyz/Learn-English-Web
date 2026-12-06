import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { cefrLevel, createdAt, id, updatedAt } from "./common";
import { sites, users } from "./identity";
import type { WritingSamples } from "./writing";

/** One way of answering a speaking question: a natural and an academic answer, each with what makes it so. */
export type SpeakingSamples = WritingSamples;
/** How many sample-answer sets a question gets (ADR 0042, update): learners switch between them. */
export const SPEAKING_SAMPLE_SETS = 3;

/** One sample answer read aloud: which set and which answer, its stored file, and a hash of the text it read. */
export type SpeakingVoiceFile = {
  set: number;
  kind: "natural" | "academic";
  assetId: string;
  /** sha256 of the answer it read: when the answer is edited, this file no longer matches it. */
  textHash: string;
  durationMs: number;
};
/** A sample answer in another language (ADR 0042, update): which answer, the language, the text, and its source's hash. */
export type SpeakingTranslation = {
  locale: "vi" | "fr" | "de";
  set: number;
  kind: "natural" | "academic";
  text: string;
  /** sha256 of the English answer it translates: when the answer is edited, it no longer matches. */
  sourceHash: string;
};
/** An English line with its Vietnamese (or other) translation, e.g. a useful phrase in a question's hints. */
export type SpeakingHintLine = { text: string; translation: string | null };
/**
 * Help for a learner before they answer (ADR 0042, update): ideas to think about, a way to start, useful words and
 * phrases, and sentence structures (a pattern with an example). Written by an admin, e.g. from an uploaded pack.
 */
export type SpeakingHints = {
  ideas: string[];
  start: SpeakingHintLine | null;
  words: SpeakingHintLine[];
  structures: { pattern: string; example: string | null; translation: string | null }[];
};
/** The voice that read a question's sample answers (ADR 0042, update), and the files it made. */
export type SpeakingVoice = {
  voiceId: string;
  voiceName: string;
  gender: string;
  accent: string;
  modelId: string;
  files: SpeakingVoiceFile[];
};

/**
 * What to do once a question is approved, chosen when it was made (ADR 0042): make its sample answers, and whether
 * they go live without an admin's check.
 */
export type SpeakingAuto = { samples: boolean; approve: boolean };

/**
 * The speaking bank (ADR 0042): questions to answer aloud, by level (A2–C1) and part: 1 short everyday questions,
 * 2 a "talk about…" card with a few prompts, 3 a discussion. The local language model (Qwen3-4B) drafts them; an
 * admin edits and approves them (or archives them). An approved question then gets natural and academic sample
 * answers, drafted by the model and approved by an admin. Learners only ever get approved questions and samples.
 * `normalized` stops the same question being saved twice for a level and part.
 */
export const speakingQuestions = pgTable(
  "speaking_questions",
  {
    id: id(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    level: cefrLevel().notNull(),
    /** 1 short questions, 2 a long turn ("talk about…" card), 3 discussion. */
    part: integer().notNull(),
    text: text().notNull(),
    normalized: text().notNull(),
    /** A part 2 card's prompts ("You should say: …"): what to talk about, in order. Empty for parts 1 and 3. */
    prompts: text()
      .array()
      .notNull()
      .default(sql`ARRAY[]::text[]`),
    topic: text(),
    /** DRAFT (made by the model, waiting for an admin), APPROVED (learners get it) or ARCHIVED. */
    status: text().notNull().default("DRAFT"),
    /** Up to SPEAKING_SAMPLE_SETS sets of sample answers, each a different way of answering. */
    samples: jsonb().$type<SpeakingSamples[]>(),
    /** DRAFT or APPROVED once sample answers exist (all the sets together). */
    samplesStatus: text(),
    auto: jsonb().$type<SpeakingAuto>(),
    /** Hints shown to learners before they answer; null when it has none (the AI doesn't make them). */
    hints: jsonb().$type<SpeakingHints>(),
    /** The sample answers read aloud by one ElevenLabs voice, made on an admin's request; null until then. */
    voice: jsonb().$type<SpeakingVoice>(),
    /** The sample answers in other languages (vi, fr, de), made on an admin's request by Qwen3-4B. */
    translations: jsonb()
      .$type<SpeakingTranslation[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    createdBy: uuid().references(() => users.id, { onDelete: "set null" }),
    decidedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("speaking_questions_id_site").on(t.id, t.siteId),
    unique("speaking_questions_text").on(t.siteId, t.level, t.part, t.normalized),
    index("speaking_questions_pick").on(t.siteId, t.level, t.part, t.status),
    check("speaking_questions_status", sql`${t.status} in ('DRAFT', 'APPROVED', 'ARCHIVED')`),
    check("speaking_questions_level", sql`${t.level} in ('A2', 'B1', 'B2', 'C1')`),
    check("speaking_questions_part", sql`${t.part} in (1, 2, 3)`),
    check("speaking_questions_text_length", sql`length(${t.text}) between 1 and 300`),
    check("speaking_questions_prompts", sql`cardinality(${t.prompts}) <= 5`),
    check(
      "speaking_questions_samples_status",
      sql`${t.samplesStatus} is null or ${t.samplesStatus} in ('DRAFT', 'APPROVED')`
    ),
  ]
);
