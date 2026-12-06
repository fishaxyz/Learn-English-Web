"use server";

import {
  ApproveSpeakingSamplesDocument,
  DeleteSpeakingQuestionDocument,
  GenerateSpeakingQuestionsDocument,
  GenerateSpeakingSamplesDocument,
  GenerateSpeakingVoiceDocument,
  GenerateSpeakingTranslationsDocument,
  UpdateSpeakingTranslationDocument,
  type SpeakingAnswerKind,
  SetSpeakingQuestionStatusDocument,
  SpeakingBankDocument,
  UpdateSpeakingQuestionDocument,
  ImportSpeakingQuestionsDocument,
  UpdateSpeakingHintsDocument,
  type SpeakingHintsInput,
  type SpeakingImportQuestionInput,
  type CefrLevel,
  type SpeakingBankAutoInput,
  type SpeakingBankQuery,
  type SpeakingBankQuestionFieldsFragment,
  type SpeakingPart,
  type WritingQuestionStatus,
  type WritingSamplesInput,
} from "@english/graphql";
import { editorMutation, editorQuery, explain } from "../../../lib/api";

/** The Speaking Bank's actions (ADR 0042). The API checks that the caller is an owner or admin each time. */
type Result<T> = { ok: true; value: T } | { ok: false; message: string };
const attempt = async <T>(run: () => Promise<T>): Promise<Result<T>> => {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
};

export type SpeakingOverview = SpeakingBankQuery["speakingBank"];
export type SpeakingQuestion = SpeakingBankQuestionFieldsFragment;
export type SpeakingFilter = {
  level: CefrLevel | null;
  part: SpeakingPart | null;
  status: WritingQuestionStatus | null;
};

export const speakingBank = async (siteId: string, filter: SpeakingFilter): Promise<Result<SpeakingOverview>> =>
  attempt(async () => (await editorQuery(SpeakingBankDocument, { siteId, ...filter })).speakingBank);

export const generateQuestions = async (
  siteId: string,
  level: CefrLevel,
  part: SpeakingPart,
  count: number,
  topic: string,
  auto: SpeakingBankAutoInput
): Promise<Result<boolean>> =>
  attempt(
    async () =>
      (
        await editorMutation(GenerateSpeakingQuestionsDocument, {
          siteId,
          level,
          part,
          count,
          topic: topic.trim() || null,
          auto,
        })
      ).generateSpeakingQuestions
  );

export const updateQuestion = async (
  siteId: string,
  id: string,
  text: string,
  prompts: string[] | null,
  topic: string
): Promise<Result<unknown>> =>
  attempt(
    async () =>
      (await editorMutation(UpdateSpeakingQuestionDocument, { siteId, id, text, prompts, topic: topic.trim() || null }))
        .updateSpeakingQuestion
  );

export const setStatus = async (siteId: string, id: string, status: WritingQuestionStatus): Promise<Result<unknown>> =>
  attempt(
    async () =>
      (await editorMutation(SetSpeakingQuestionStatusDocument, { siteId, id, status })).setSpeakingQuestionStatus
  );

export const deleteQuestion = async (siteId: string, id: string): Promise<Result<boolean>> =>
  attempt(async () => (await editorMutation(DeleteSpeakingQuestionDocument, { siteId, id })).deleteSpeakingQuestion);

/** All three sets again, or (`set`) only that one, different from the others; the remade sets lose their voice and translations. */
export const generateSamples = async (
  siteId: string,
  id: string,
  set: number | null = null
): Promise<Result<boolean>> =>
  attempt(
    async () => (await editorMutation(GenerateSpeakingSamplesDocument, { siteId, id, set })).generateSpeakingSamples
  );

export const approveSamples = async (
  siteId: string,
  id: string,
  samples: WritingSamplesInput[]
): Promise<Result<unknown>> =>
  attempt(
    async () => (await editorMutation(ApproveSpeakingSamplesDocument, { siteId, id, samples })).approveSpeakingSamples
  );

/** One ElevenLabs voice reads every sample answer of the question (ADR 0042); it uses credits. */
export const generateVoice = async (siteId: string, id: string, voiceId: string): Promise<Result<boolean>> =>
  attempt(
    async () => (await editorMutation(GenerateSpeakingVoiceDocument, { siteId, id, voiceId })).generateSpeakingVoice
  );

/** Qwen3-14B translates every saved sample answer into these languages (ADR 0042). */
export const generateTranslations = async (siteId: string, id: string, locales: string[]): Promise<Result<boolean>> =>
  attempt(
    async () =>
      (await editorMutation(GenerateSpeakingTranslationsDocument, { siteId, id, locales })).generateSpeakingTranslations
  );

/** An admin's correction of one translation. */
export const updateTranslation = async (
  siteId: string,
  id: string,
  locale: string,
  set: number,
  kind: SpeakingAnswerKind,
  text: string
): Promise<Result<unknown>> =>
  attempt(
    async () =>
      (await editorMutation(UpdateSpeakingTranslationDocument, { siteId, id, locale, set, kind, text }))
        .updateSpeakingTranslation
  );

/** An uploaded question pack, added as drafts with its hints and sample answers. */
export const importQuestions = async (
  siteId: string,
  level: CefrLevel,
  part: SpeakingPart,
  topic: string,
  questions: SpeakingImportQuestionInput[]
): Promise<Result<{ added: number; skipped: string[] }>> =>
  attempt(
    async () =>
      (
        await editorMutation(ImportSpeakingQuestionsDocument, {
          siteId,
          level,
          part,
          topic: topic.trim() || null,
          questions,
        })
      ).importSpeakingQuestions
  );

/** A question's hints, replaced (null removes them). */
export const updateHints = async (
  siteId: string,
  id: string,
  hints: SpeakingHintsInput | null
): Promise<Result<SpeakingQuestion>> =>
  attempt(async () => (await editorMutation(UpdateSpeakingHintsDocument, { siteId, id, hints })).updateSpeakingHints);
