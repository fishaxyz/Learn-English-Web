"use server";

import {
  BuildSpeakingAnswerDocument,
  type BuildSpeakingAnswerMutation,
  RandomSpeakingQuestionDocument,
  SpeakingQuestionDocument,
  SpeakingQuestionsDocument,
  type CefrLevel,
  type PublicSpeakingQuestionFieldsFragment,
  type SpeakingPart,
  type SpeakingQuestionsQuery,
} from "@english/graphql";
import { headers } from "next/headers";
import { ApiError, visitorMutation, visitorQuery } from "../../lib/api";

export type SpeakingQuestion = PublicSpeakingQuestionFieldsFragment;
export type SpeakingItem = SpeakingQuestionsQuery["speakingQuestions"][number];
type Outcome<T> = { ok: true; value: T } | { ok: false; message: string };

const LEVELS: CefrLevel[] = ["A1", "A2", "B1", "B2", "C1", "C2"];
const PARTS: SpeakingPart[] = ["PART_1", "PART_2", "PART_3"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function visitor() {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? null;
}

async function run<T>(call: (visitor: string | null) => Promise<T>): Promise<Outcome<T>> {
  try {
    return { ok: true, value: await call(await visitor()) };
  } catch {
    return { ok: false, message: "Something went wrong. Try again in a moment." };
  }
}

const bad = (level: CefrLevel, part: SpeakingPart) => !LEVELS.includes(level) || !PARTS.includes(part);

/** A random approved question for the level and part, not one already seen when there are others; null if none. */
export async function randomQuestion(
  level: CefrLevel,
  part: SpeakingPart,
  seen: string[]
): Promise<Outcome<SpeakingQuestion | null>> {
  if (bad(level, part)) return { ok: false, message: "Choose a level and a part." };
  const exclude = seen.filter((id) => UUID.test(id)).slice(-100);
  return run(
    async (v) =>
      (await visitorQuery(RandomSpeakingQuestionDocument, { level, part, exclude }, v)).randomSpeakingQuestion ?? null
  );
}

/** A question the learner picked from the list. */
export async function questionById(id: string): Promise<Outcome<SpeakingQuestion | null>> {
  if (!UUID.test(id)) return { ok: false, message: "That question isn't available." };
  return run(async (v) => (await visitorQuery(SpeakingQuestionDocument, { id }, v)).speakingQuestion ?? null);
}

/** The level and part's approved questions, to browse. */
export async function questionList(level: CefrLevel, part: SpeakingPart): Promise<Outcome<SpeakingItem[]>> {
  if (bad(level, part)) return { ok: false, message: "Choose a level and a part." };
  return run(async (v) => (await visitorQuery(SpeakingQuestionsDocument, { level, part }, v)).speakingQuestions);
}

export type BuiltAnswer = BuildSpeakingAnswerMutation["buildSpeakingAnswer"];

/**
 * Build your own answer (ADR 0042, update): the learner's ideas, one per line, become one finished spoken answer at
 * the question's level (Qwen3-4B), with the fixes made to their words and a tip. Nothing is stored.
 */
export async function buildAnswer(questionId: string, ideas: string[]): Promise<Outcome<BuiltAnswer>> {
  if (!UUID.test(questionId)) return { ok: false, message: "That question isn't available." };
  const lines = ideas.map((i) => i.trim()).filter(Boolean);
  if (!lines.length) return { ok: false, message: "Write at least one idea first." };
  try {
    const v = await visitor();
    return {
      ok: true,
      value: (await visitorMutation(BuildSpeakingAnswerDocument, { questionId, ideas: lines.slice(0, 12) }, v))
        .buildSpeakingAnswer,
    };
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.code === "VALIDATION_ERROR") return { ok: false, message: error.message };
      if (error.code === "RATE_LIMITED")
        return { ok: false, message: "That's a lot of answers! Wait a minute, then try again." };
      if (error.code === "UNAVAILABLE")
        return { ok: false, message: "The AI helper isn't available right now. Try again in a minute." };
    }
    return { ok: false, message: "Something went wrong. Try again in a moment." };
  }
}
