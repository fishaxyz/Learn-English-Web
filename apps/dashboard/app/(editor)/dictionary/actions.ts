"use server";

import {
  AddDictionaryWordsFromPublishedDocument,
  DictionaryEntriesDocument,
  DictionaryOverviewDocument,
  MakeDictionaryDetailsDocument,
  AddDictionaryWordBankDocument,
  type AddDictionaryWordBankMutation,
  type DictionaryDetailsProgressFieldsFragment,
  ResumeDictionaryVoicingDocument,
  RevoiceDictionaryEntriesDocument,
  SetDictionaryVoicesDocument,
  UpdateDictionaryEntryDocument,
  type DictionaryEntryFieldsFragment,
  type DictionaryEntryInput,
  type DictionaryOverviewFieldsFragment,
} from "@english/graphql";
import { editorMutation, editorQuery, explain } from "../../../lib/api";

/** The Quick dictionary admin page's actions (ADR 0014). The API checks the editor's role for each. */
type Result<T> = { ok: true; value: T } | { ok: false; message: string };
const attempt = async <T>(run: () => Promise<T>): Promise<Result<T>> => {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
};

export const dictionaryOverview = async (siteId: string): Promise<Result<DictionaryOverviewFieldsFragment>> =>
  attempt(async () => (await editorQuery(DictionaryOverviewDocument, { siteId })).dictionaryOverview);

export const searchDictionary = async (
  siteId: string,
  search: string
): Promise<Result<DictionaryEntryFieldsFragment[]>> =>
  attempt(
    async () =>
      (await editorQuery(DictionaryEntriesDocument, { siteId, search: search.slice(0, 100), first: 50 }))
        .dictionaryEntries
  );

export const updateDictionaryEntry = async (
  siteId: string,
  id: string,
  input: DictionaryEntryInput
): Promise<Result<DictionaryEntryFieldsFragment>> =>
  attempt(
    async () => (await editorMutation(UpdateDictionaryEntryDocument, { siteId, id, input })).updateDictionaryEntry
  );

export const revoiceDictionary = async (siteId: string, ids: string[] | "all"): Promise<Result<number>> =>
  attempt(
    async () =>
      (await editorMutation(RevoiceDictionaryEntriesDocument, ids === "all" ? { siteId, all: true } : { siteId, ids }))
        .revoiceDictionaryEntries
  );

export const setDictionaryVoices = async (siteId: string, voiceUk: string, voiceUs: string): Promise<Result<boolean>> =>
  attempt(
    async () => (await editorMutation(SetDictionaryVoicesDocument, { siteId, voiceUk, voiceUs })).setDictionaryVoices
  );

export const resumeDictionaryVoicing = async (siteId: string): Promise<Result<boolean>> =>
  attempt(async () => (await editorMutation(ResumeDictionaryVoicingDocument, { siteId })).resumeDictionaryVoicing);

export const addWordsFromPublished = async (siteId: string): Promise<Result<number>> =>
  attempt(
    async () =>
      (await editorMutation(AddDictionaryWordsFromPublishedDocument, { siteId })).addDictionaryWordsFromPublished
  );

/** Word details (ADR 0044): start or carry on; one word's again; or the failed ones again. */
export const makeDictionaryDetails = async (
  siteId: string,
  options: { entryId?: string; retryFailed?: boolean; approve?: number } = {}
): Promise<Result<DictionaryDetailsProgressFieldsFragment>> =>
  attempt(
    async () =>
      (
        await editorMutation(MakeDictionaryDetailsDocument, {
          siteId,
          entryId: options.entryId ?? null,
          retryFailed: options.retryFailed ?? false,
          approve: options.approve ?? 0,
        })
      ).makeDictionaryDetails
  );

/** The word bank (ADR 0045): NGSL and NAWL words into the dictionary (new ones are voiced). */
export const addWordBank = async (
  siteId: string
): Promise<Result<AddDictionaryWordBankMutation["addDictionaryWordBank"]>> =>
  attempt(async () => (await editorMutation(AddDictionaryWordBankDocument, { siteId })).addDictionaryWordBank);
