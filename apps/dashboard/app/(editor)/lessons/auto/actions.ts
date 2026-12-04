"use server";

import { AutoCreateLessonDocument, AutoWriteLessonAgainDocument, type CefrLevel } from "@english/graphql";
import { editorMutation, explain } from "../../../../lib/api";

/** Auto Create Lesson's actions (ADR 0029). The API checks that the caller is an owner or admin each time. */
type Result<T> = { ok: true; value: T } | { ok: false; message: string };

export async function autoCreateLesson(input: {
  siteId: string;
  topic: string;
  level: CefrLevel;
  words: number;
  examStyle: boolean;
}): Promise<Result<string>> {
  try {
    const r = await editorMutation(AutoCreateLessonDocument, { input: { ...input, topic: input.topic || null } });
    return { ok: true, value: r.autoCreateLesson };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

export async function autoWriteAgain(localizationId: string): Promise<Result<boolean>> {
  try {
    return {
      ok: true,
      value: (await editorMutation(AutoWriteLessonAgainDocument, { localizationId })).autoWriteLessonAgain,
    };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}
