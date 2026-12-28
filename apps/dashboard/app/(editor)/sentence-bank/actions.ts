"use server";

import {
  DeleteSentencePromptsDocument,
  GenerateSentencePromptsDocument,
  SentenceBankDocument,
  SetSentencePromptStatusDocument,
  UpdateSentencePromptDocument,
  type CefrLevel,
  type SentenceBankPromptFieldsFragment,
  type SentenceBankQuery,
  type SentenceTopic,
  type WritingQuestionStatus,
} from "@english/graphql";
import { editorMutation, editorQuery, explain } from "../../../lib/api";

/** The Sentence Bank's actions (ADR 0048). The API checks that the caller is an owner or admin each time. */
type Result<T> = { ok: true; value: T } | { ok: false; message: string };
const attempt = async <T>(run: () => Promise<T>): Promise<Result<T>> => {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
};

export type SentenceBank = SentenceBankQuery["sentenceBank"];
export type SentencePromptItem = SentenceBankPromptFieldsFragment;
export type SentenceFilter = {
  level: CefrLevel | null;
  topic: SentenceTopic | null;
  status: WritingQuestionStatus | null;
};

export const sentenceBank = async (siteId: string, filter: SentenceFilter): Promise<Result<SentenceBank>> =>
  attempt(async () => (await editorQuery(SentenceBankDocument, { siteId, ...filter })).sentenceBank);

export const generatePrompts = async (
  siteId: string,
  level: CefrLevel,
  topic: SentenceTopic,
  count: number
): Promise<Result<boolean>> =>
  attempt(
    async () =>
      (await editorMutation(GenerateSentencePromptsDocument, { siteId, level, topic, count })).generateSentencePrompts
  );

export const updatePrompt = async (
  siteId: string,
  id: string,
  prompt: string,
  answer: string,
  topic: SentenceTopic
): Promise<Result<SentencePromptItem>> =>
  attempt(
    async () =>
      (await editorMutation(UpdateSentencePromptDocument, { siteId, id, prompt, answer, topic })).updateSentencePrompt
  );

export const setPromptStatus = async (
  siteId: string,
  ids: string[],
  status: WritingQuestionStatus
): Promise<Result<number>> =>
  attempt(
    async () => (await editorMutation(SetSentencePromptStatusDocument, { siteId, ids, status })).setSentencePromptStatus
  );

export const deletePrompts = async (siteId: string, ids: string[]): Promise<Result<number>> =>
  attempt(async () => (await editorMutation(DeleteSentencePromptsDocument, { siteId, ids })).deleteSentencePrompts);
