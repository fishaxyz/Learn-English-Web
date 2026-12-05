"use server";

import {
  AddLexicalSheetDocument,
  ApproveLexicalItemsDocument,
  DeleteLexicalItemsDocument,
  SuggestLexicalItemsDocument,
  DraftPreparationDocument,
  PrepareAgainDocument,
  ApplyTranslationDocument,
  type PreparationFieldsFragment,
  type VocabularySuggestionsState,
  DraftLexicalItemsDocument,
  type LexicalItemFieldsFragment,
  type LexicalItemApproval,
  ApproveAudioTrackDocument,
  ApproveQuestionSuggestionsDocument,
  ApproveTranslationsDocument,
  LinkTranslationChunksDocument,
  ApproveChunkTranslationsDocument,
  DraftChunkTranslationsDocument,
  DraftChunkTranslationsJobDocument,
  type ChunkTranslationApproval,
  type DraftChunkTranslationsFieldsFragment,
  ApproveAnalysesDocument,
  DraftAnalysisDocument,
  DraftAnalysisJobDocument,
  type AnalysisApproval,
  type DraftAnalysisFieldsFragment,
  DraftTranslationsDocument,
  TranslateDraftDocument,
  type DraftTranslationsFieldsFragment,
  DraftQuestionSuggestionsDocument,
  RejectQuestionSuggestionsDocument,
  SuggestQuestionsDocument,
  type QuestionSuggestionsFieldsFragment,
  ArchiveResourceDocument,
  DeleteResourceDocument,
  DeleteAudioTrackDocument,
  DraftAudioDocument,
  RequestConversationVoiceoverDocument,
  RequestVoiceoversDocument,
  type ConversationVoiceoverInput,
  VoiceCatalogDocument,
  type AudioTrackFieldsFragment,
  type VoiceCatalogQuery,
  PublishNowDocument,
  PublishResourceDocument,
  ReturnToDraftDocument,
  SaveExerciseSetsDocument,
  SenseSearchDocument,
  StartDraftDocument,
  SubmitForReviewDocument,
  UpdateDraftDocument,
  type CefrLevel,
  type EditorialSummaryFragment,
  type SenseSearchQuery,
} from "@english/graphql";
import { revalidatePath } from "next/cache";
import { editorMutation, editorQuery, explain } from "../../../../lib/api";

// Every action asks the API, which checks the editor's role and the draft's version; these only translate.
export type ActionResult = { ok: true; summary: EditorialSummaryFragment } | { ok: false; message: string };

async function attempt(work: () => Promise<EditorialSummaryFragment>): Promise<ActionResult> {
  try {
    return { ok: true, summary: await work() };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

export type DraftFields = {
  title: string;
  summary: string | null;
  cefrLevel: CefrLevel | null;
  body: unknown;
  topicSlugs: string[];
  /** A reading's translation languages (ADR 0034). */
  translationLocales?: string[];
};

export async function saveDraft(localizationId: string, lockVersion: number, fields: DraftFields) {
  return attempt(async () => {
    const data = await editorMutation(UpdateDraftDocument, { input: { localizationId, lockVersion, ...fields } });
    return data.updateDraft;
  });
}

export async function saveExercises(localizationId: string, lockVersion: number, sets: unknown) {
  return attempt(
    async () => (await editorMutation(SaveExerciseSetsDocument, { localizationId, lockVersion, sets })).saveExerciseSets
  );
}

export async function submitForReview(localizationId: string, lockVersion: number) {
  return attempt(
    async () => (await editorMutation(SubmitForReviewDocument, { localizationId, lockVersion })).submitForReview
  );
}

export async function returnToDraft(localizationId: string, lockVersion: number, note: string | null) {
  return attempt(
    async () => (await editorMutation(ReturnToDraftDocument, { localizationId, lockVersion, note })).returnToDraft
  );
}

export async function publish(localizationId: string, lockVersion: number) {
  return attempt(
    async () => (await editorMutation(PublishResourceDocument, { localizationId, lockVersion })).publishResource
  );
}

/** Admins and owners: draft → live in one step, without the review queue. */
export async function publishNow(localizationId: string, lockVersion: number) {
  return attempt(async () => (await editorMutation(PublishNowDocument, { localizationId, lockVersion })).publishNow);
}

export async function startDraft(localizationId: string) {
  return attempt(async () => (await editorMutation(StartDraftDocument, { localizationId })).startDraft);
}

export async function archive(resourceId: string) {
  return attempt(async () => (await editorMutation(ArchiveResourceDocument, { resourceId })).archiveResource);
}

/**
 * Owners and admins: delete a lesson for good (ADR 0040). A lesson that was ever published needs
 * `confirmPublished`, given only after the confirm dialog's typed confirmation; the API checks it again.
 */
export async function deleteLesson(
  resourceId: string,
  confirmPublished: boolean
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    await editorMutation(DeleteResourceDocument, { resourceId, confirmPublished });
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
  revalidatePath("/lessons");
  return { ok: true };
}

/** Published word senses on the lesson's site, for vocabulary links. */
export async function searchSenses(siteDomain: string, query: string): Promise<SenseSearchQuery["lexicalSearch"]> {
  const q = query.trim().slice(0, 100);
  if (!q) return [];
  try {
    return (await editorQuery(SenseSearchDocument, { query: q }, siteDomain)).lexicalSearch;
  } catch {
    return [];
  }
}

// --- Voice-overs

export type TracksResult = { ok: true; tracks: AudioTrackFieldsFragment[] } | { ok: false; message: string };

export async function voiceCatalog(
  siteId: string
): Promise<{ ok: true; catalog: VoiceCatalogQuery["voiceCatalog"] } | { ok: false; message: string }> {
  try {
    return { ok: true, catalog: (await editorQuery(VoiceCatalogDocument, { siteId })).voiceCatalog };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

export async function draftTracks(resourceId: string): Promise<TracksResult> {
  try {
    const data = await editorQuery(DraftAudioDocument, { id: resourceId });
    return { ok: true, tracks: data.editorialResource?.localizations[0]?.draft?.audioTracks ?? [] };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

export async function requestVoiceovers(localizationId: string, voiceIds: string[]): Promise<TracksResult> {
  try {
    return {
      ok: true,
      tracks: (await editorMutation(RequestVoiceoversDocument, { localizationId, voiceIds })).requestVoiceovers,
    };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

export async function requestConversation(input: ConversationVoiceoverInput): Promise<TracksResult> {
  try {
    return {
      ok: true,
      tracks: (await editorMutation(RequestConversationVoiceoverDocument, { input })).requestConversationVoiceover,
    };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

export async function approveTrack(id: string): Promise<{ ok: boolean; message?: string }> {
  try {
    await editorMutation(ApproveAudioTrackDocument, { id });
    return { ok: true };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

export async function deleteTrack(id: string): Promise<{ ok: boolean; message?: string }> {
  try {
    await editorMutation(DeleteAudioTrackDocument, { id });
    return { ok: true };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

// --- Suggested questions

export async function draftQuestionSuggestions(
  resourceId: string
): Promise<{ ok: true; suggestions: QuestionSuggestionsFieldsFragment } | { ok: false; message: string }> {
  try {
    const r = await editorQuery(DraftQuestionSuggestionsDocument, { id: resourceId });
    const draft = r.editorialResource?.localizations[0]?.draft;
    if (!draft) return { ok: false, message: "There's no draft." };
    return { ok: true, suggestions: draft.questionSuggestions };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

export async function approveQuestions(localizationId: string, lockVersion: number, ids: string[]) {
  return attempt(
    async () =>
      (await editorMutation(ApproveQuestionSuggestionsDocument, { localizationId, lockVersion, ids }))
        .approveQuestionSuggestions
  );
}

export async function rejectQuestions(
  localizationId: string,
  ids: string[]
): Promise<{ ok: boolean; message?: string }> {
  try {
    await editorMutation(RejectQuestionSuggestionsDocument, { localizationId, ids });
    return { ok: true };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

export async function suggestQuestionsAgain(localizationId: string): Promise<{ ok: boolean; message?: string }> {
  try {
    await editorMutation(SuggestQuestionsDocument, { localizationId });
    return { ok: true };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

// --- Translations (bilingual reading; text only)

export async function draftTranslations(
  resourceId: string,
  locale: string
): Promise<{ ok: true; translations: DraftTranslationsFieldsFragment } | { ok: false; message: string }> {
  try {
    const r = await editorQuery(DraftTranslationsDocument, { id: resourceId, locale });
    const draft = r.editorialResource?.localizations[0]?.draft;
    if (!draft) return { ok: false, message: "There's no draft." };
    return { ok: true, translations: draft.translations };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

export async function translateDraft(
  localizationId: string,
  locale: string,
  redoDrafts: boolean
): Promise<{ ok: boolean; message?: string }> {
  try {
    await editorMutation(TranslateDraftDocument, { localizationId, locale, redoDrafts });
    return { ok: true };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

export async function approveTranslations(
  localizationId: string,
  items: { id: string; text: string }[]
): Promise<{ ok: true; count: number } | { ok: false; message: string }> {
  try {
    const r = await editorMutation(ApproveTranslationsDocument, { localizationId, items });
    return { ok: true, count: r.approveTranslations };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

/** Chunk links (ADR 0022): links each analysed chunk to its piece of a language's translations. */
export async function linkTranslationChunks(
  localizationId: string,
  locale: string,
  redo: boolean
): Promise<{ ok: boolean; message?: string }> {
  try {
    await editorMutation(LinkTranslationChunksDocument, { localizationId, locale, redo });
    return { ok: true };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

/** Chunk-by-chunk translations (ADR 0021): the draft's analysed sentences with their chunk translations. */
export async function draftChunkTranslations(
  resourceId: string,
  locale: string
): Promise<{ ok: true; chunks: DraftChunkTranslationsFieldsFragment } | { ok: false; message: string }> {
  try {
    const r = await editorQuery(DraftChunkTranslationsDocument, { id: resourceId, locale });
    const draft = r.editorialResource?.localizations[0]?.draft;
    if (!draft) return { ok: false, message: "There's no draft." };
    return { ok: true, chunks: draft.chunkTranslations };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

export async function startChunkTranslations(
  localizationId: string,
  locale: string,
  redoDrafts: boolean
): Promise<{ ok: boolean; message?: string }> {
  try {
    await editorMutation(DraftChunkTranslationsJobDocument, { localizationId, locale, redoDrafts });
    return { ok: true };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

export async function approveChunkTranslations(
  localizationId: string,
  locale: string,
  items: ChunkTranslationApproval[]
): Promise<{ ok: true; count: number } | { ok: false; message: string }> {
  try {
    const r = await editorMutation(ApproveChunkTranslationsDocument, { localizationId, locale, items });
    return { ok: true, count: r.approveChunkTranslations };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

/** Analysis Mode (ADR 0019): the draft's sentences with their analyses. */
export async function draftAnalysis(
  resourceId: string
): Promise<{ ok: true; analysis: DraftAnalysisFieldsFragment } | { ok: false; message: string }> {
  try {
    const r = await editorQuery(DraftAnalysisDocument, { id: resourceId });
    const draft = r.editorialResource?.localizations[0]?.draft;
    if (!draft) return { ok: false, message: "There's no draft." };
    return { ok: true, analysis: draft.analysis };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

export async function startAnalysis(
  localizationId: string,
  redoDrafts: boolean
): Promise<{ ok: boolean; message?: string }> {
  try {
    await editorMutation(DraftAnalysisJobDocument, { localizationId, redoDrafts });
    return { ok: true };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

export async function approveAnalyses(
  localizationId: string,
  items: AnalysisApproval[]
): Promise<{ ok: true; count: number } | { ok: false; message: string }> {
  try {
    const r = await editorMutation(ApproveAnalysesDocument, { localizationId, items });
    return { ok: true, count: r.approveAnalyses };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

export type LexicalSuggestionsState = { state: VocabularySuggestionsState; usedLanguageModel: boolean | null };

export async function draftLexicalItems(
  resourceId: string
): Promise<
  | { ok: true; items: LexicalItemFieldsFragment[]; suggestions: LexicalSuggestionsState }
  | { ok: false; message: string }
> {
  try {
    const r = await editorQuery(DraftLexicalItemsDocument, { id: resourceId });
    const draft = r.editorialResource?.localizations[0]?.draft;
    if (!draft) return { ok: false, message: "There's no draft." };
    return { ok: true, items: draft.lexicalItems, suggestions: draft.lexicalSuggestions };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

export async function addLexicalSheet(
  localizationId: string,
  sheet: string,
  language: string
): Promise<{ ok: true; added: number; updated: number } | { ok: false; message: string }> {
  try {
    const r = await editorMutation(AddLexicalSheetDocument, { localizationId, sheet, language });
    return { ok: true, ...r.addLexicalSheet };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

export async function approveLexicalItems(
  localizationId: string,
  items: LexicalItemApproval[]
): Promise<{ ok: true; count: number } | { ok: false; message: string }> {
  try {
    const r = await editorMutation(ApproveLexicalItemsDocument, { localizationId, items });
    return { ok: true, count: r.approveLexicalItems };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

/** "Suggest with AI" (ADR 0031): the local AI reads the saved script for more items, meanings in `language`. */
export async function suggestLexicalItems(
  localizationId: string,
  language: string
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    await editorMutation(SuggestLexicalItemsDocument, { localizationId, language });
    return { ok: true };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

export async function deleteLexicalItems(
  localizationId: string,
  ids: string[]
): Promise<{ ok: true; count: number } | { ok: false; message: string }> {
  try {
    const r = await editorMutation(DeleteLexicalItemsDocument, { localizationId, ids });
    return { ok: true, count: r.deleteLexicalItems };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

// --- Translation and grammar, made automatically (ADR 0032)

export async function draftPreparation(
  resourceId: string
): Promise<{ ok: true; preparation: PreparationFieldsFragment } | { ok: false; message: string }> {
  try {
    const r = await editorQuery(DraftPreparationDocument, { id: resourceId });
    const draft = r.editorialResource?.localizations[0]?.draft;
    if (!draft) return { ok: false, message: "There's no draft." };
    return { ok: true, preparation: draft.preparation };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

/** "Apply" in the Script step (ADR 0035): keeps the languages and starts the translation and grammar. */
export async function applyTranslation(
  localizationId: string,
  locales: string[]
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    await editorMutation(ApplyTranslationDocument, { localizationId, locales });
    return { ok: true };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

export async function prepareAgain(localizationId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    await editorMutation(PrepareAgainDocument, { localizationId });
    return { ok: true };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}
