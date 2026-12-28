import type { SentenceTopic } from "../../generated/resolvers";
import { AppError } from "../../errors";

/**
 * Build a sentence (ADR 0047): key words split by slashes, and the learner's full sentence built from them. The API
 * checks the input and passes it to the writing service (Qwen3-4B, the Writing check and a word check); nothing is
 * stored and sentences are never logged.
 */
export const MAX_PROMPT_CHARS = 200;
export const MAX_SENTENCE_CHARS = 400;
export const MAX_SENTENCE_WORDS = 50;

export const SENTENCE_TOPICS: Record<SentenceTopic, string> = {
  DAILY_LIFE: "daily-life",
  WORK: "work",
  TRAVEL: "travel",
  FOOD: "food",
  STUDY: "study",
  HEALTH: "health",
  SHOPPING: "shopping",
};

const tidy = (s: string) => s.replace(/\s+/g, " ").trim();

/** The prompt being answered, tidied, or VALIDATION_ERROR: it must have at least two word groups. */
export function validPrompt(prompt: string): string {
  const p = tidy(prompt);
  if (!p || p.length > MAX_PROMPT_CHARS || p.split("/").filter((g) => g.trim()).length < 2)
    throw new AppError("VALIDATION_ERROR", "Get a new set of prompts first.");
  return p;
}

/** The learner's sentence, tidied, or VALIDATION_ERROR with a message they can act on. */
export function validSentence(sentence: string): string {
  const s = tidy(sentence);
  if (!s) throw new AppError("VALIDATION_ERROR", "Write your sentence first.");
  if (s.length > MAX_SENTENCE_CHARS || s.split(" ").length > MAX_SENTENCE_WORDS)
    throw new AppError("VALIDATION_ERROR", `Write one sentence of at most ${MAX_SENTENCE_WORDS} words.`);
  return s;
}
