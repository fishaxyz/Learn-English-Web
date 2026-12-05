import type { Database } from "@english/database";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Logger } from "../../logger";
import { TRANSLATION_LOCALES } from "../translations/service";
import {
  analysisPassage,
  answerKey,
  article,
  readingTest,
  TRANSLATION_COLOR,
  vocabulary,
  type ArticleOptions,
  type LessonDocument,
} from "./document";
import { toDocx } from "./docx";
import { publishedLesson, type DownloadLesson } from "./lesson";
import { toPdf } from "./pdf";

/**
 * GET /downloads/<revision>/<file>.<pdf|docx>[?language=vi][&inline=1] (ADR 0013): a published lesson's Reading test, answer
 * key, vocabulary or Analysis Mode passage (ADR 0019), made on request. Only the version a lesson currently publishes has downloads. Published
 * versions never change, so each file is kept once made (a small in-memory cache).
 *
 * The article (the passage as the learner reads it) takes the reading page's switches:
 * `?translation=vi|fr|de` (each sentence's translation under it; `&layout=paragraph` puts each paragraph's under the
 * paragraph), `&analysis=1` (Analysis Mode) and `&color=1f4e8c` (the translations' colour).
 */
export const DOWNLOAD_FILES = {
  "reading-test": { name: "reading-test", make: (l: DownloadLesson) => readingTest(l) },
  "answer-key": { name: "answer-key", make: (l: DownloadLesson) => answerKey(l) },
  vocabulary: { name: "vocabulary", make: (l: DownloadLesson, language: string) => vocabulary(l, language) },
  analysis: { name: "analysis", make: (l: DownloadLesson) => analysisPassage(l) },
} as const;
const HEX = /^[0-9a-f]{6}$/i;
export type DownloadFile = keyof typeof DOWNLOAD_FILES;

const FORMATS = {
  pdf: { type: "application/pdf", write: toPdf },
  docx: { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", write: toDocx },
} as const;
const PATH = /^\/downloads\/([0-9a-f-]{36})\/(reading-test|answer-key|vocabulary|analysis|article)\.(pdf|docx)$/;
const MAX_CACHED = 60;

export function createDownloads({ db, log }: { db: Database; log: Logger }) {
  const cache = new Map<string, { body: Buffer; filename: string }>();

  async function make(
    revisionId: string,
    file: DownloadFile | "article",
    format: keyof typeof FORMATS,
    language: string,
    view: ArticleOptions
  ) {
    const key =
      file === "article"
        ? `${revisionId}/article/${format}/${view.translation ?? ""}/${view.analysis ? 1 : 0}/${view.color}/${view.layout}`
        : `${revisionId}/${file}/${format}/${file === "vocabulary" ? language : ""}`;
    const hit = cache.get(key);
    if (hit) return hit;
    const lesson = await publishedLesson(db, revisionId);
    if (!lesson) return null;
    if (file === "answer-key" && !lesson.sets.length) return null;
    if (file === "vocabulary" && !lesson.lexicalItems.length) return null;
    if (file === "analysis" && !lesson.analysed) return null;
    const doc: LessonDocument =
      file === "article" ? article(lesson, view) : DOWNLOAD_FILES[file].make(lesson, language);
    // The article's name says what it has: "…-article-vi-analysis.pdf".
    const extra =
      file === "vocabulary"
        ? `-${language}`
        : file === "article"
          ? `${view.translation ? `-${view.translation}` : ""}${view.analysis && lesson.analysed ? "-analysis" : ""}`
          : "";
    const made = {
      body: await FORMATS[format].write(doc),
      filename: `${lesson.slug}-${file}${extra}.${format}`,
    };
    cache.set(key, made);
    // The oldest file goes first when the cache is full.
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value ?? "");
    return made;
  }

  /** Handles /downloads/… paths; returns false for any other path. */
  function handle(req: IncomingMessage, res: ServerResponse): boolean {
    const url = new URL(req.url ?? "/", "http://local");
    if (!url.pathname.startsWith("/downloads/")) return false;
    const match = PATH.exec(url.pathname);
    if (!match || (req.method !== "GET" && req.method !== "HEAD")) {
      res.writeHead(404).end();
      return true;
    }
    const [, revisionId = "", file = "", format = ""] = match as unknown as [string, string, DownloadFile, "pdf"];
    const language = url.searchParams.get("language") ?? "vi";
    const translation = url.searchParams.get("translation") || null;
    const color = url.searchParams.get("color") ?? TRANSLATION_COLOR;
    const view: ArticleOptions = {
      translation,
      analysis: url.searchParams.get("analysis") === "1",
      color: color.toLowerCase(),
      layout: url.searchParams.get("layout") === "paragraph" ? "paragraph" : "sentence",
    };
    if ((translation && !(TRANSLATION_LOCALES as readonly string[]).includes(translation)) || !HEX.test(color)) {
      res.writeHead(400, { "content-type": "text/plain" }).end("Unknown translation language or colour");
      return true;
    }
    // ?inline=1: shown in the browser (the website's previews) rather than saved.
    const inline = url.searchParams.get("inline") === "1";
    if (!(TRANSLATION_LOCALES as readonly string[]).includes(language)) {
      res.writeHead(400, { "content-type": "text/plain" }).end("Unknown language");
      return true;
    }
    make(revisionId, file as DownloadFile | "article", format as keyof typeof FORMATS, language, view).then(
      (made) => {
        if (!made) return void res.writeHead(404).end();
        res.writeHead(200, {
          "content-type": FORMATS[format as keyof typeof FORMATS].type,
          "content-length": made.body.length,
          "content-disposition": `${inline ? "inline" : "attachment"}; filename="${made.filename}"`,
          "cache-control": "public, max-age=300",
          "x-content-type-options": "nosniff",
        });
        res.end(req.method === "HEAD" ? undefined : made.body);
      },
      (error: unknown) => {
        log.error({ err: error, revisionId, file, format }, "download failed");
        if (!res.headersSent) res.writeHead(500).end();
      }
    );
    return true;
  }

  return { handle };
}
