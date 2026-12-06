"use server";

import {
  RandomSpeakingQuestionDocument,
  SpeakingQuestionDocument,
  SpeakingQuestionsDocument,
  type CefrLevel,
  type PublicSpeakingQuestionFieldsFragment,
  type SpeakingPart,
  type SpeakingQuestionsQuery,
} from "@english/graphql";
import { headers } from "next/headers";
import { visitorQuery } from "../../lib/api";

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
