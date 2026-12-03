"use server";

import {
  ApproveWritingHintsDocument,
  BatchWritingQuestionsDocument,
  ApproveWritingSamplesDocument,
  DeleteWritingQuestionDocument,
  GenerateWritingHintsDocument,
  GenerateWritingQuestionsDocument,
  GenerateWritingSamplesDocument,
  SetWritingQuestionStatusDocument,
  UpdateWritingQuestionDocument,
  WritingBankDocument,
  WritingBankQuestionDocument,
  type CefrLevel,
  type WritingBankQuery,
  type WritingBankQuestionFieldsFragment,
  type WritingBankAutoInput,
  type WritingBatchAction,
  type WritingHintsInput,
  type WritingQuestionStatus,
  type WritingSamplesInput,
} from "@english/graphql";
import { editorMutation, editorQuery, explain } from "../../../lib/api";

/** The Writing Bank's actions (ADR 0027). The API checks that the caller is an owner or admin each time. */
type Result<T> = { ok: true; value: T } | { ok: false; message: string };
const attempt = async <T>(run: () => Promise<T>): Promise<Result<T>> => {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
};

export type BankOverview = WritingBankQuery["writingBank"];
export type BankQuestion = WritingBankQuestionFieldsFragment;

export const writingBank = async (
  siteId: string,
  filter: {
    level: CefrLevel | null;
    status: WritingQuestionStatus | null;
    needsHints: string | null;
    needsSamples: boolean;
  }
): Promise<Result<BankOverview>> =>
  attempt(async () => (await editorQuery(WritingBankDocument, { siteId, ...filter })).writingBank);

/** One action on many chosen questions; the API skips (and counts) those it doesn't apply to. */
export const batchQuestions = async (
  siteId: string,
  ids: string[],
  action: WritingBatchAction,
  locales: string[] | null
): Promise<Result<{ changed: number; skipped: number }>> =>
  attempt(
    async () =>
      (await editorMutation(BatchWritingQuestionsDocument, { siteId, ids, action, locales })).batchWritingQuestions
  );

export const bankQuestion = async (siteId: string, id: string): Promise<Result<BankQuestion | null>> =>
  attempt(async () => (await editorQuery(WritingBankQuestionDocument, { siteId, id })).writingBankQuestion ?? null);

export const generateQuestions = async (
  siteId: string,
  level: CefrLevel,
  count: number,
  topic: string,
  auto: WritingBankAutoInput
): Promise<Result<boolean>> =>
  attempt(
    async () =>
      (
        await editorMutation(GenerateWritingQuestionsDocument, {
          siteId,
          level,
          count,
          topic: topic || null,
          auto: auto.hintLocales.length || auto.samples ? auto : null,
        })
      ).generateWritingQuestions
  );

export const updateQuestion = async (
  siteId: string,
  id: string,
  text: string,
  topic: string
): Promise<Result<BankQuestion>> =>
  attempt(
    async () =>
      (await editorMutation(UpdateWritingQuestionDocument, { siteId, id, text, topic: topic || null }))
        .updateWritingQuestion
  );

export const setQuestionStatus = async (
  siteId: string,
  id: string,
  status: WritingQuestionStatus
): Promise<Result<BankQuestion>> =>
  attempt(
    async () =>
      (await editorMutation(SetWritingQuestionStatusDocument, { siteId, id, status })).setWritingQuestionStatus
  );

export const deleteQuestion = async (siteId: string, id: string): Promise<Result<boolean>> =>
  attempt(async () => (await editorMutation(DeleteWritingQuestionDocument, { siteId, id })).deleteWritingQuestion);

export const generateHints = async (siteId: string, id: string, locale: string): Promise<Result<boolean>> =>
  attempt(
    async () => (await editorMutation(GenerateWritingHintsDocument, { siteId, id, locale })).generateWritingHints
  );

export const approveHints = async (
  siteId: string,
  id: string,
  locale: string,
  hints: WritingHintsInput
): Promise<Result<BankQuestion>> =>
  attempt(
    async () => (await editorMutation(ApproveWritingHintsDocument, { siteId, id, locale, hints })).approveWritingHints
  );

export const generateSamples = async (siteId: string, id: string): Promise<Result<boolean>> =>
  attempt(async () => (await editorMutation(GenerateWritingSamplesDocument, { siteId, id })).generateWritingSamples);

export const approveSamples = async (
  siteId: string,
  id: string,
  samples: WritingSamplesInput
): Promise<Result<BankQuestion>> =>
  attempt(
    async () => (await editorMutation(ApproveWritingSamplesDocument, { siteId, id, samples })).approveWritingSamples
  );
