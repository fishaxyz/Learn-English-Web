import { z } from "zod";
import { AppError } from "../../errors";

/**
 * The Writing check (ADR 0026). The work is done by the Python writing service (spaCy, ERRANT and the local
 * language model); the API checks the input, limits how often each visitor may ask, and passes the result on.
 * Nothing is stored and the sentence is never logged.
 */

export const MAX_WORDS = 40;
export const MAX_CHARS = 400;

const issue = z.object({
  start: z.number().int().min(0),
  end: z.number().int().min(0),
  original: z.string(),
  suggestion: z.string(),
  category: z.enum(["GRAMMAR", "WORD_CHOICE", "SPELLING", "PUNCTUATION"]),
  label: z.string(),
  explanation: z.string(),
});
const rewrite = z.object({ text: z.string(), note: z.string() });
const result = z.object({
  original: z.string(),
  corrected: z.string(),
  isCorrect: z.boolean(),
  issues: z.array(issue).max(60),
  natural: rewrite,
  academic: rewrite,
});

export type SentenceCheckResult = z.infer<typeof result>;
export type WritingChecker = (text: string) => Promise<SentenceCheckResult>;

/** The learner's sentence, tidied, or VALIDATION_ERROR with a message they can act on. */
export function validSentence(text: string): string {
  const sentence = text.replace(/\s+/g, " ").trim();
  if (!sentence) throw new AppError("VALIDATION_ERROR", "Write a sentence first.");
  if (sentence.length > MAX_CHARS || sentence.split(" ").length > MAX_WORDS) {
    throw new AppError("VALIDATION_ERROR", `Write one sentence of at most ${MAX_WORDS} words.`);
  }
  return sentence;
}

const unavailable = () =>
  new AppError("UNAVAILABLE", "The writing check isn't available right now. Try again in a minute.");

/** Calls the writing service at `baseUrl`; without one, every check is UNAVAILABLE. */
export function createWritingChecker(
  baseUrl: string | undefined,
  { timeoutMs = 120_000, fetchImpl = fetch }: { timeoutMs?: number; fetchImpl?: typeof fetch } = {}
): WritingChecker {
  return async (text) => {
    if (!baseUrl) throw unavailable();
    let res: Response;
    try {
      res = await fetchImpl(`${baseUrl.replace(/\/$/, "")}/check`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw unavailable();
    }
    if (res.status === 400) {
      throw new AppError("VALIDATION_ERROR", `Write one sentence of at most ${MAX_WORDS} words.`);
    }
    if (!res.ok) throw unavailable();
    const parsed = result.safeParse(await res.json().catch(() => null));
    if (!parsed.success) throw unavailable();
    return parsed.data;
  };
}
