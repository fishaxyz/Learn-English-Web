import type { ChatMessageInput, ChatTopic } from "../../generated/resolvers";
import { AppError } from "../../errors";
import type { ChatAsk } from "./service";

/**
 * Chatting (ADR 0046): the browser keeps the chat and sends its last messages with each new one. The API checks
 * the input and passes it to the writing service (the AI friend and the Writing check); nothing is stored and the
 * messages are never logged.
 */
export const MAX_CHAT_WORDS = 60;
export const MAX_CHAT_CHARS = 500;
export const MAX_CHAT_HISTORY = 10;
const MAX_HISTORY_CHARS = 600;

const tidy = (s: string) => s.replace(/\s+/g, " ").trim();

export const CHAT_TOPICS: Record<ChatTopic, string> = {
  ANYTHING: "anything",
  DAILY_LIFE: "daily-life",
  TRAVEL: "travel",
  FOOD: "food",
  WORK_STUDY: "work-study",
  HOBBIES: "hobbies",
  FILMS_MUSIC: "films-music",
};

/** A new message, tidied (null: the friend opens the chat), or VALIDATION_ERROR with a message to act on. */
export function validChatMessage(message: string | null | undefined): string | null {
  if (message === null || message === undefined) return null;
  const text = tidy(message);
  if (!text) throw new AppError("VALIDATION_ERROR", "Write a message first.");
  if (text.length > MAX_CHAT_CHARS || text.split(" ").length > MAX_CHAT_WORDS)
    throw new AppError("VALIDATION_ERROR", `Keep a message under ${MAX_CHAT_WORDS} words.`);
  return text;
}

/** The last 10 messages, tidied and shortened; empty ones dropped. */
export function chatHistory(history: readonly ChatMessageInput[]): ChatAsk["history"] {
  return history
    .slice(-MAX_CHAT_HISTORY)
    .map((m) => ({ role: m.role === "LEARNER" ? ("learner" as const) : ("friend" as const), text: tidy(m.text) }))
    .filter((m) => m.text)
    .map((m) => ({ ...m, text: m.text.slice(0, MAX_HISTORY_CHARS) }));
}
