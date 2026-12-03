"use server";

import {
  ApproveWritingHintsDocument,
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
  level: CefrLevel | null,
  status: WritingQuestionStatus | null
): Promise<Result<BankOverview>> =>
  attempt(async () => (await editorQuery(WritingBankDocument, { siteId, level, status })).writingBank);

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
