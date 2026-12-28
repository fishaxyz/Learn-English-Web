"use server";

import {
  CheckBuiltSentenceDocument,
  NewSentencePromptsDocument,
  type CheckBuiltSentenceMutation,
  type NewSentencePromptsMutation,
  type SentenceTopic,
  CheckWritingDocument,
  NewWritingQuestionDocument,
  RandomWritingQuestionDocument,
  ReviewWritingDocument,
  RewriteWritingDocument,
  WritingHintsDocument,
  WritingQuestionDocument,
  WritingQuestionsDocument,
  type CefrLevel,
  type PublicWritingQuestionFieldsFragment,
  type CheckWritingMutation,
  type ReviewWritingMutation,
  type RewriteWritingMutation,
  type WritingHintsMutation,
  type WritingQuestionsQuery,
} from "@english/graphql";
import { headers } from "next/headers";
import { ApiError, visitorMutation, visitorQuery } from "../../lib/api";

export type Correction = CheckWritingMutation["checkWriting"];
export type Review = ReviewWritingMutation["reviewWriting"];
export type Rewrites = RewriteWritingMutation["rewriteWriting"];
export type Hints = WritingHintsMutation["writingHints"];
export type BankQuestion = PublicWritingQuestionFieldsFragment;
export type Samples = NonNullable<BankQuestion["samples"]>;
export type BankItem = WritingQuestionsQuery["writingQuestions"][number];
type Outcome<T> = { ok: true; value: T } | { ok: false; message: string };

const MESSAGES: Record<string, string> = {
  RATE_LIMITED: "You've asked a lot in a short time. Wait a minute, then try again.",
  UNAVAILABLE: "The writing check isn't available right now. Try again in a minute.",
};
const LEVELS: CefrLevel[] = ["A1", "A2", "B1", "B2", "C1", "C2"];
const LANGUAGES = ["vi", "fr", "de"];
const MAX_TEXT = 4000;
const MAX_QUESTION = 300;

async function visitor() {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? null;
}

async function run<T>(call: (visitor: string | null) => Promise<T>): Promise<Outcome<T>> {
  try {
    return { ok: true, value: await call(await visitor()) };
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.code === "VALIDATION_ERROR") return { ok: false, message: error.message };
      const known = MESSAGES[error.code];
      if (known) return { ok: false, message: known };
    }
    return { ok: false, message: "Something went wrong. Try again in a moment." };
  }
}

const badText = (text: unknown) => typeof text !== "string" || !text.trim() || text.length > MAX_TEXT;
const badQuestion = (q: unknown) => q !== null && (typeof q !== "string" || q.length > MAX_QUESTION);
const refused = { ok: false as const, message: "That can't be checked. Write it again and retry." };

/** Marks one paragraph's mistakes (ADR 0026). Nothing is stored. */
export async function checkWriting(text: string): Promise<Outcome<Correction>> {
  if (badText(text)) return refused;
  return run(async (v) => (await visitorMutation(CheckWritingDocument, { text }, v)).checkWriting);
}

/** The teacher's comment on the whole text and, for an answer, whether it answers the question. */
export async function reviewWriting(text: string, question: string | null): Promise<Outcome<Review>> {
  if (badText(text) || badQuestion(question)) return refused;
  return run(async (v) => (await visitorMutation(ReviewWritingDocument, { text, question }, v)).reviewWriting);
}

/** A paragraph's natural and academic versions. */
export async function rewriteWriting(text: string, question: string | null): Promise<Outcome<Rewrites>> {
  if (badText(text) || badQuestion(question)) return refused;
  return run(async (v) => (await visitorMutation(RewriteWritingDocument, { text, question }, v)).rewriteWriting);
}

/** A new question to answer, written for the level. */
export async function newQuestion(level: CefrLevel): Promise<Outcome<string>> {
  if (!LEVELS.includes(level)) return { ok: false, message: "Choose a level." };
  return run(async (v) => (await visitorMutation(NewWritingQuestionDocument, { level }, v)).newWritingQuestion);
}

/** Ideas, words, sentence structures and a starter for a question, translated into the learner's language. */
export async function writingHints(question: string, level: CefrLevel, language: string): Promise<Outcome<Hints>> {
  if (badText(question) || question.length > MAX_QUESTION || !LEVELS.includes(level)) {
    return { ok: false, message: "Ask for a new question first." };
  }
  const lang = LANGUAGES.includes(language) ? language : "vi";
  return run(
    async (v) => (await visitorMutation(WritingHintsDocument, { question, level, language: lang }, v)).writingHints
  );
}

// --- The writing bank (ADR 0027): approved questions, with their hints and sample answers ready.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const languageOf = (language: string) => (LANGUAGES.includes(language) ? language : "vi");

/** A random approved question for the level, not one already seen when there are others; null when there's none. */
export async function bankQuestion(
  level: CefrLevel,
  language: string,
  seen: string[]
): Promise<Outcome<BankQuestion | null>> {
  if (!LEVELS.includes(level)) return { ok: false, message: "Choose a level." };
  const exclude = seen.filter((id) => UUID.test(id)).slice(-100);
  return run(
    async (v) =>
      (await visitorQuery(RandomWritingQuestionDocument, { level, language: languageOf(language), exclude }, v))
        .randomWritingQuestion ?? null
  );
}

/** A question the learner picked from the list. */
export async function bankQuestionById(id: string, language: string): Promise<Outcome<BankQuestion | null>> {
  if (!UUID.test(id)) return { ok: false, message: "That question isn't available." };
  return run(
    async (v) =>
      (await visitorQuery(WritingQuestionDocument, { id, language: languageOf(language) }, v)).writingQuestion ?? null
  );
}

/** The level's approved questions, to browse. */
export async function bankQuestions(level: CefrLevel): Promise<Outcome<BankItem[]>> {
  if (!LEVELS.includes(level)) return { ok: false, message: "Choose a level." };
  return run(async (v) => (await visitorQuery(WritingQuestionsDocument, { level }, v)).writingQuestions);
}

// --- Build a sentence (ADR 0047): key words split by slashes, and the learner's full sentence built from them.

export type SentencePrompt = NewSentencePromptsMutation["newSentencePrompts"][number];
export type BuiltCheck = CheckBuiltSentenceMutation["checkBuiltSentence"];
const TOPICS: SentenceTopic[] = ["DAILY_LIFE", "WORK", "TRAVEL", "FOOD", "STUDY", "HEALTH", "SHOPPING"];

/** Up to 5 prompts: random approved ones from the bank (not those in `seen`), or written live when it has none. */
export async function sentencePrompts(
  level: CefrLevel,
  /** null: all topics, mixed. */
  topic: SentenceTopic | null,
  seen: string[] = []
): Promise<Outcome<SentencePrompt[]>> {
  if (!LEVELS.includes(level) || (topic !== null && !TOPICS.includes(topic)))
    return { ok: false, message: "Choose a level and a topic." };
  const exclude = seen.filter((id) => UUID.test(id)).slice(-300);
  return run(
    async (v) => (await visitorMutation(NewSentencePromptsDocument, { level, topic, exclude }, v)).newSentencePrompts
  );
}

/** The learner's sentence checked for mistakes and for every prompt word. */
export async function checkBuiltSentence(prompt: string, sentence: string): Promise<Outcome<BuiltCheck>> {
  if (badQuestion(prompt) || !prompt || badText(sentence) || sentence.length > 400) {
    return { ok: false, message: "Write one sentence, then check it." };
  }
  return run(
    async (v) => (await visitorMutation(CheckBuiltSentenceDocument, { prompt, sentence }, v)).checkBuiltSentence
  );
}
