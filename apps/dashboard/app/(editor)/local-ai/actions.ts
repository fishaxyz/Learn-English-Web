"use server";

import {
  DownloadLocalModelDocument,
  LocalAiDocument,
  type LocalAiFieldsFragment,
  type LocalAiSlotId,
  SwitchLocalModelDocument,
} from "@english/graphql";
import { editorMutation, editorQuery, explain } from "../../../lib/api";

/** Local AI models (ADR 0043). The API checks that the caller is an owner or admin each time. */
export type LocalAi = LocalAiFieldsFragment;
export type Result<T> = { ok: true; value: T } | { ok: false; message: string };
const attempt = async <T>(run: () => Promise<T>): Promise<Result<T>> => {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
};

export const loadLocalAi = async (siteId: string) =>
  attempt(async () => (await editorQuery(LocalAiDocument, { siteId })).localAi);

export const switchLocalModel = async (siteId: string, slot: LocalAiSlotId, model: string | null) =>
  attempt(async () => (await editorMutation(SwitchLocalModelDocument, { siteId, slot, model })).switchLocalModel);

export const downloadLocalModel = async (siteId: string, model: string) =>
  attempt(async () => (await editorMutation(DownloadLocalModelDocument, { siteId, model })).downloadLocalModel);
