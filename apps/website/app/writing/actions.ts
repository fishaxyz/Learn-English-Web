"use server";

import { CheckSentenceDocument, type CheckSentenceMutation } from "@english/graphql";
import { headers } from "next/headers";
import { ApiError, visitorMutation } from "../../lib/api";

export type SentenceCheck = CheckSentenceMutation["checkSentence"];
export type CheckOutcome = { ok: true; result: SentenceCheck } | { ok: false; message: string };

const MESSAGES: Record<string, string> = {
  RATE_LIMITED: "You've checked a lot of sentences in a short time. Wait a minute, then try again.",
  UNAVAILABLE: "The writing check isn't available right now. Try again in a minute.",
};

/** Checks one sentence on the API (ADR 0026). Nothing is stored. */
export async function checkSentence(text: string): Promise<CheckOutcome> {
  if (typeof text !== "string" || text.length > 2000) return { ok: false, message: "Write one shorter sentence." };
  const h = await headers();
  const visitor = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip");
  try {
    const data = await visitorMutation(CheckSentenceDocument, { text }, visitor ?? null);
    return { ok: true, result: data.checkSentence };
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.code === "VALIDATION_ERROR") return { ok: false, message: error.message };
      const known = MESSAGES[error.code];
      if (known) return { ok: false, message: known };
    }
    return { ok: false, message: "Something went wrong while checking. Try again in a moment." };
  }
}
