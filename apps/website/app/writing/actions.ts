"use server";

import {
  CheckWritingDocument,
  NewWritingQuestionDocument,
  WritingHintsDocument,
  type CefrLevel,
  type CheckWritingMutation,
  type WritingHintsMutation,
} from "@english/graphql";
import { headers } from "next/headers";
import { ApiError, visitorMutation } from "../../lib/api";

export type WritingCheck = CheckWritingMutation["checkWriting"];
export type CheckOutcome = { ok: true; result: WritingCheck } | { ok: false; message: string };
export type QuestionOutcome = { ok: true; question: string } | { ok: false; message: string };
export type Hints = WritingHintsMutation["writingHints"];
export type HintsOutcome = { ok: true; hints: Hints } | { ok: false; message: string };

const MESSAGES: Record<string, string> = {
  RATE_LIMITED: "You've asked a lot in a short time. Wait a minute, then try again.",
  UNAVAILABLE: "The writing check isn't available right now. Try again in a minute.",
};
const LEVELS: CefrLevel[] = ["A1", "A2", "B1", "B2", "C1", "C2"];

async function visitor() {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? null;
}

function problem(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "VALIDATION_ERROR") return error.message;
    const known = MESSAGES[error.code];
    if (known) return known;
  }
  return "Something went wrong. Try again in a moment.";
}

/** Checks free writing, or an answer to `question` (ADR 0026). Nothing is stored. */
export async function checkWriting(text: string, question: string | null): Promise<CheckOutcome> {
  if (typeof text !== "string" || text.length > 3000) return { ok: false, message: "Write something shorter." };
  if (question !== null && (typeof question !== "string" || question.length > 300)) {
    return { ok: false, message: "That question can't be used. Ask for a new one." };
  }
  try {
    const data = await visitorMutation(CheckWritingDocument, { text, question }, await visitor());
    return { ok: true, result: data.checkWriting };
  } catch (error) {
    return { ok: false, message: problem(error) };
  }
}

/** A new question to answer, written for the level. */
export async function newQuestion(level: CefrLevel): Promise<QuestionOutcome> {
  if (!LEVELS.includes(level)) return { ok: false, message: "Choose a level." };
  try {
    const data = await visitorMutation(NewWritingQuestionDocument, { level }, await visitor());
    return { ok: true, question: data.newWritingQuestion };
  } catch (error) {
    return { ok: false, message: problem(error) };
  }
}

/** Ideas, useful words and a starter for a question, at its level. */
export async function writingHints(question: string, level: CefrLevel): Promise<HintsOutcome> {
  if (typeof question !== "string" || !question.trim() || question.length > 300 || !LEVELS.includes(level)) {
    return { ok: false, message: "Ask for a new question first." };
  }
  try {
    const data = await visitorMutation(WritingHintsDocument, { question, level }, await visitor());
    return { ok: true, hints: data.writingHints };
  } catch (error) {
    return { ok: false, message: problem(error) };
  }
}
