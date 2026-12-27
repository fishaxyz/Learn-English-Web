"use server";

import {
  ChatTurnDocument,
  type CefrLevel,
  type ChatMessageInput,
  type ChatTopic,
  type ChatTurnMutation,
} from "@english/graphql";
import { headers } from "next/headers";
import { ApiError, visitorMutation } from "../../lib/api";

export type ChatTurn = ChatTurnMutation["chatTurn"];
export type ChatCorrection = NonNullable<ChatTurn["correction"]>;
type Outcome<T> = { ok: true; value: T } | { ok: false; message: string; offline?: boolean };

const LEVELS: CefrLevel[] = ["A1", "A2", "B1", "B2", "C1", "C2"];
const TOPICS: ChatTopic[] = ["ANYTHING", "DAILY_LIFE", "TRAVEL", "FOOD", "WORK_STUDY", "HOBBIES", "FILMS_MUSIC"];
const MAX_TEXT = 600;

/**
 * Chatting (ADR 0046): the AI friend's next message and the correction of the learner's new one. The chat itself
 * stays in the learner's browser; only its last 10 messages are sent, and nothing is stored.
 */
export async function chatTurn(
  level: CefrLevel,
  topic: ChatTopic,
  history: ChatMessageInput[],
  message: string | null
): Promise<Outcome<ChatTurn>> {
  if (!LEVELS.includes(level) || !TOPICS.includes(topic)) return { ok: false, message: "Choose a level and a topic." };
  if (message !== null && (typeof message !== "string" || !message.trim() || message.length > MAX_TEXT)) {
    return { ok: false, message: "Write a shorter message." };
  }
  const recent = history
    .slice(-10)
    .filter((m) => (m.role === "LEARNER" || m.role === "FRIEND") && typeof m.text === "string")
    .map((m) => ({ role: m.role, text: m.text.slice(0, MAX_TEXT) }));
  const h = await headers();
  const visitor = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? null;
  try {
    return {
      ok: true,
      value: (await visitorMutation(ChatTurnDocument, { level, topic, history: recent, message }, visitor)).chatTurn,
    };
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.code === "VALIDATION_ERROR") return { ok: false, message: error.message };
      if (error.code === "RATE_LIMITED")
        return { ok: false, message: "You're chatting very fast! Wait a minute, then send it again." };
      if (error.code === "UNAVAILABLE")
        return { ok: false, offline: true, message: "Your AI friend is offline right now. Try again in a minute." };
    }
    return { ok: false, message: "Something went wrong. Try again in a moment." };
  }
}
