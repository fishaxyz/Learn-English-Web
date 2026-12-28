import { z } from "zod";
import { AppError } from "../../errors";

/**
 * The Writing check (ADR 0026). The work is done by the Python writing service (spaCy, ERRANT and the local
 * language model); the API checks the input, limits how often each visitor may ask, and passes the result on.
 * Nothing is stored and the learner's text is never logged.
 */

// Both modes: up to 300 words (the website checks them a paragraph at a time).
export const MAX_WORDS = 300;
export const MAX_CHARS = 2400;
export const MAX_QUESTION_CHARS = 300;
export const HINT_LANGUAGES = ["vi", "fr", "de"] as const;

const issue = z.object({
  start: z.number().int().min(0),
  end: z.number().int().min(0),
  original: z.string(),
  suggestion: z.string(),
  category: z.enum(["GRAMMAR", "WORD_CHOICE", "SPELLING", "PUNCTUATION"]),
  label: z.string(),
  explanation: z.string(),
  fixStart: z.number().int().min(0).nullable().default(null),
  fixEnd: z.number().int().min(0).nullable().default(null),
});
const correction = z.object({
  original: z.string(),
  corrected: z.string(),
  isCorrect: z.boolean(),
  issues: z.array(issue).max(300),
});
const review = z.object({
  comment: z.string().max(300),
  relevance: z.object({ verdict: z.enum(["YES", "PARTLY", "NO"]), feedback: z.string() }).nullable(),
});
const rewrite = z.object({ text: z.string(), note: z.string() });
const rewrites = z.object({ natural: rewrite, academic: rewrite });
const asked = z.object({ question: z.string().min(1).max(MAX_QUESTION_CHARS) });
const translated = z.object({ text: z.string().max(300), translation: z.string().max(400) });
export const hinted = z.object({
  ideas: z.array(z.string().max(300)).min(1).max(5),
  words: z.array(translated).max(12),
  structures: z
    .array(z.object({ pattern: z.string().max(200), example: z.string().max(400), translation: z.string().max(500) }))
    .max(6),
  starter: translated,
});

export type WritingCorrectionResult = z.infer<typeof correction>;
export type WritingReviewResult = z.infer<typeof review>;
export type WritingRewritesResult = z.infer<typeof rewrites>;
export type WritingHintsResult = z.infer<typeof hinted>;
export type QuestionLevel = "A2" | "B1" | "B2" | "C1";
export type HintLanguage = (typeof HINT_LANGUAGES)[number];
export type WritingService = {
  check: (text: string) => Promise<WritingCorrectionResult>;
  review: (text: string, question: string | null) => Promise<WritingReviewResult>;
  rewrite: (text: string, question: string | null) => Promise<WritingRewritesResult>;
  question: (level: QuestionLevel) => Promise<string>;
  hints: (question: string, level: QuestionLevel, language: HintLanguage) => Promise<WritingHintsResult>;
  /** A learner's ideas for a speaking question as one finished answer at its level (ADR 0042, update). */
  speakingAnswer: (ask: SpeakingAnswerAsk) => Promise<BuiltSpeakingAnswer>;
  /** Chatting (ADR 0046): the AI friend's next message, and the learner message's real errors. */
  chat: (ask: ChatAsk) => Promise<ChatTurnResult>;
  /** Build a sentence (ADR 0047): 5 prompts at a level and on a topic. */
  sentencePrompts: (level: string, topic: string) => Promise<SentencePromptResult[]>;
  /** Build a sentence: a learner's sentence checked for mistakes and for every prompt word. */
  checkBuilt: (prompt: string, sentence: string) => Promise<BuiltCheckResult>;
};

const prompts = z.object({
  prompts: z
    .array(z.object({ prompt: z.string().min(1).max(200), answer: z.string().min(1).max(400) }))
    .min(1)
    .max(10),
});
export type SentencePromptResult = z.infer<typeof prompts>["prompts"][number];
const builtCheck = z.object({ isCorrect: z.boolean(), missing: z.array(z.string()).max(10), correction });
export type BuiltCheckResult = z.infer<typeof builtCheck>;

export type ChatAsk = {
  level: string;
  topic: string;
  history: { role: "learner" | "friend"; text: string }[];
  message: string | null;
};
const chatTurn = z.object({
  reply: z.string().min(1).max(600),
  correction: z
    .object({ original: z.string(), corrected: z.string(), issues: z.array(issue).min(1).max(60) })
    .nullable(),
});
export type ChatTurnResult = z.infer<typeof chatTurn>;

export type SpeakingAnswerAsk = {
  question: string;
  prompts: string[];
  level: QuestionLevel;
  part: 1 | 2 | 3;
  ideas: string[];
};
export const builtAnswer = z.object({
  answer: z.string().min(1).max(4000),
  fixes: z.array(z.object({ from: z.string().max(300), to: z.string().max(300), why: z.string().max(300) })).max(10),
  tip: z.string().max(400),
});
export type BuiltSpeakingAnswer = z.infer<typeof builtAnswer>;

export const MAX_IDEAS = 12;
export const MAX_IDEA_CHARS = 300;

/** A learner's ideas, one per line: bullets taken off, empty lines dropped; 1 to 12 lines of up to 300 characters. */
export function validIdeas(ideas: readonly string[]): string[] {
  const lines = ideas.map((i) => tidy(i.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, ""))).filter(Boolean);
  if (!lines.length) throw new AppError("VALIDATION_ERROR", "Write at least one idea.");
  if (lines.length > MAX_IDEAS) throw new AppError("VALIDATION_ERROR", `Write up to ${MAX_IDEAS} ideas.`);
  if (lines.some((l) => l.length > MAX_IDEA_CHARS))
    throw new AppError("VALIDATION_ERROR", `Keep each idea under ${MAX_IDEA_CHARS} characters.`);
  return lines;
}

const tidy = (s: string) => s.replace(/\s+/g, " ").trim();
const tooLong = () => new AppError("VALIDATION_ERROR", `Write at most ${MAX_WORDS} words.`);

/** The learner's text, tidied, or VALIDATION_ERROR with a message they can act on. */
export function validText(text: string): string {
  const writing = tidy(text);
  if (!writing) throw new AppError("VALIDATION_ERROR", "Write something first.");
  if (writing.length > MAX_CHARS || writing.split(" ").length > MAX_WORDS) throw tooLong();
  return writing;
}

/** An optional question, tidied (null when there's none), or VALIDATION_ERROR when it's too long. */
export function validOptionalQuestion(question: string | null | undefined): string | null {
  const q = question ? tidy(question) : "";
  if (q.length > MAX_QUESTION_CHARS) throw new AppError("VALIDATION_ERROR", "That question is too long.");
  return q || null;
}

/** The question hints are asked for, tidied, or VALIDATION_ERROR. */
export function validQuestion(question: string): string {
  const q = tidy(question);
  if (!q || q.length > MAX_QUESTION_CHARS) throw new AppError("VALIDATION_ERROR", "Ask for a new question first.");
  return q;
}

export function hintLanguage(language: string | null | undefined): HintLanguage {
  const l = (language ?? "vi") as HintLanguage;
  if (!HINT_LANGUAGES.includes(l)) throw new AppError("VALIDATION_ERROR", "Hints come in vi, fr or de.");
  return l;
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
  // A 300-word paragraph can take a few minutes on a CPU.
  { timeoutMs = 300_000, fetchImpl = fetch }: { timeoutMs?: number; fetchImpl?: typeof fetch } = {}
): WritingService {
  async function call<T>(path: string, body: unknown, schema: z.ZodType<T>): Promise<T> {
    if (!baseUrl) throw unavailable();
    let res: Response;
    try {
      res = await fetchImpl(`${baseUrl.replace(/\/$/, "")}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw unavailable();
    }
    if (res.status === 400) throw tooLong();
    if (!res.ok) throw unavailable();
    const parsed = schema.safeParse(await res.json().catch(() => null));
    if (!parsed.success) throw unavailable();
    return parsed.data;
  }
  return {
    check: (text) => call("/check", { text }, correction),
    review: (text, question) => call("/review", question ? { text, question } : { text }, review),
    rewrite: (text, question) => call("/rewrite", question ? { text, question } : { text }, rewrites),
    question: async (level) => (await call("/question", { level }, asked)).question,
    hints: (question, level, language) => call("/hints", { question, level, language }, hinted),
    speakingAnswer: (ask) => call("/speaking-answer", ask, builtAnswer),
    sentencePrompts: async (level, topic) => (await call("/build-prompts", { level, topic }, prompts)).prompts,
    checkBuilt: (prompt, sentence) => call("/build-check", { prompt, sentence }, builtCheck),
    chat: (ask) => call("/chat", ask.message === null ? { ...ask, message: undefined } : ask, chatTurn),
  };
}
