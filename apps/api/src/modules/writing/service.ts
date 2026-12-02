import { z } from "zod";
import { AppError } from "../../errors";

/**
 * The Writing check (ADR 0026). The work is done by the Python writing service (spaCy, ERRANT and the local
 * language model); the API checks the input, limits how often each visitor may ask, and passes the result on.
 * Nothing is stored and the learner's text is never logged.
 */

// Free writing: one sentence. An answer to a question: a few sentences.
export const MAX_WORDS = 40;
export const MAX_CHARS = 400;
export const MAX_ANSWER_WORDS = 80;
export const MAX_ANSWER_CHARS = 800;
export const MAX_QUESTION_CHARS = 300;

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
  question: z.string().nullable(),
  relevance: z.object({ verdict: z.enum(["YES", "PARTLY", "NO"]), feedback: z.string() }).nullable(),
  original: z.string(),
  corrected: z.string(),
  isCorrect: z.boolean(),
  issues: z.array(issue).max(100),
  natural: rewrite,
  academic: rewrite,
  comment: z.string().max(300).default(""),
});
const asked = z.object({ question: z.string().min(1).max(MAX_QUESTION_CHARS) });

export type WritingCheckResult = z.infer<typeof result>;
export type QuestionLevel = "A2" | "B1" | "B2" | "C1";
export type WritingService = {
  check: (text: string, question: string | null) => Promise<WritingCheckResult>;
  question: (level: QuestionLevel) => Promise<string>;
};

const tidy = (s: string) => s.replace(/\s+/g, " ").trim();
const tooLong = (words: number) =>
  new AppError(
    "VALIDATION_ERROR",
    words === MAX_WORDS ? `Write one sentence of at most ${words} words.` : `Write at most ${words} words.`
  );

/** The learner's text and question, tidied, or VALIDATION_ERROR with a message they can act on. */
export function validWriting(text: string, question?: string | null): { text: string; question: string | null } {
  const writing = tidy(text);
  const q = question ? tidy(question) : "";
  if (!writing) throw new AppError("VALIDATION_ERROR", "Write something first.");
  if (q.length > MAX_QUESTION_CHARS) throw new AppError("VALIDATION_ERROR", "That question is too long.");
  const [words, chars] = q ? [MAX_ANSWER_WORDS, MAX_ANSWER_CHARS] : [MAX_WORDS, MAX_CHARS];
  if (writing.length > chars || writing.split(" ").length > words) throw tooLong(words);
  return { text: writing, question: q || null };
}

/** Questions are written for A2–C1: the very first and very last levels are asked one step in. */
export function questionLevel(level: string): QuestionLevel {
  if (level === "A1") return "A2";
  if (level === "C2") return "C1";
  return level as QuestionLevel;
}

const unavailable = () =>
  new AppError("UNAVAILABLE", "The writing check isn't available right now. Try again in a minute.");

/** Calls the writing service at `baseUrl`; without one, everything answers UNAVAILABLE. */
export function createWritingService(
  baseUrl: string | undefined,
  { timeoutMs = 180_000, fetchImpl = fetch }: { timeoutMs?: number; fetchImpl?: typeof fetch } = {}
): WritingService {
  async function call(path: string, body: unknown, ms: number) {
    if (!baseUrl) throw unavailable();
    let res: Response;
    try {
      res = await fetchImpl(`${baseUrl.replace(/\/$/, "")}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(ms),
      });
    } catch {
      throw unavailable();
    }
    return res;
  }
  return {
    async check(text, question) {
      const res = await call("/check", question ? { text, question } : { text }, timeoutMs);
      if (res.status === 400) throw tooLong(question ? MAX_ANSWER_WORDS : MAX_WORDS);
      if (!res.ok) throw unavailable();
      const parsed = result.safeParse(await res.json().catch(() => null));
      if (!parsed.success) throw unavailable();
      return parsed.data;
    },
    async question(level) {
      const res = await call("/question", { level }, 60_000);
      if (!res.ok) throw unavailable();
      const parsed = asked.safeParse(await res.json().catch(() => null));
      if (!parsed.success) throw unavailable();
      return parsed.data.question;
    },
  };
}
