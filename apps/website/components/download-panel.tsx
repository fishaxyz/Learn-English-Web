"use client";

import type { ReadingLessonQuery } from "@english/graphql";
import { useState } from "react";
import { languageName } from "../lib/languages";

type Lesson = Extract<NonNullable<ReadingLessonQuery["resourceBySlug"]>, { downloads: unknown }>;
export type LessonDownload = Lesson["downloads"][number];

const FILES = [
  {
    file: "READING_TEST",
    name: "Reading test",
    icon: "📄",
    note: "The passage and its questions, like an IELTS paper",
  },
  { file: "ANSWER_KEY", name: "Answer key", icon: "✅", note: "The answers, with explanations" },
  { file: "VOCABULARY", name: "Vocabulary", icon: "📚", note: "" },
  { file: "ANALYSIS", name: "Analysis Mode", icon: "🎨", note: "The passage coloured by sentence parts" },
] as const;

/** A link with its query: the vocabulary in the learner's language, and `inline` for a preview. */
function linkOf(d: LessonDownload, language: string, inline = false) {
  const url = new URL(d.url);
  if (d.file === "VOCABULARY") url.searchParams.set("language", language);
  if (inline) url.searchParams.set("inline", "1");
  return url.toString();
}

/**
 * The lesson's Download tab (ADR 0013): a card for each file (the Reading test, its answer key, the vocabulary and
 * the Analysis Mode passage), each with a preview of its PDF and buttons to download it as PDF or Word. Previews
 * open inside the card on a computer, and in a new tab on a phone (phones don't show PDFs inside a page).
 */
export function DownloadPanel({ downloads, language }: { downloads: LessonDownload[]; language: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const files = FILES.filter((f) => downloads.some((d) => d.file === f.file));
  if (!files.length) return <p className="text-muted">There are no files to download for this lesson yet.</p>;
  const button =
    "items-center gap-1.5 rounded-full border border-line px-4 py-1.5 text-sm font-semibold hover:border-accent hover:text-accent";
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">
        Preview a file, or download it as a PDF or a Word document to print or study offline.
      </p>
      <ul className="grid gap-4 sm:grid-cols-2">
        {files.map(({ file, name, icon, note }) => {
          const pdf = downloads.find((d) => d.file === file && d.format === "PDF");
          const word = downloads.find((d) => d.file === file && d.format === "DOCX");
          const previewing = open === file && pdf;
          const preview = pdf ? linkOf(pdf, language, true) : null;
          return (
            <li
              key={file}
              aria-label={name}
              className={`flex flex-col gap-3 rounded-3xl border border-line/70 bg-surface p-5 shadow-soft ${
                previewing ? "sm:col-span-2" : ""
              }`}
            >
              <div className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className="grid size-11 shrink-0 place-items-center rounded-2xl bg-paper text-xl"
                >
                  {icon}
                </span>
                <div className="flex flex-col">
                  <h3 className="text-base font-semibold">{name}</h3>
                  <p className="text-sm text-muted">
                    {file === "VOCABULARY"
                      ? `Meanings and translations in ${languageName(language)} (change it in Reading settings)`
                      : note}
                  </p>
                </div>
              </div>
              {previewing && preview ? (
                <div className="flex flex-col gap-2">
                  <iframe
                    title={`${name} preview`}
                    src={preview}
                    className="h-[75vh] w-full rounded-2xl border border-line bg-paper"
                  />
                  <a
                    href={preview}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="self-start text-sm text-accent underline underline-offset-2"
                  >
                    Open the preview in a new tab
                  </a>
                </div>
              ) : null}
              <div className="mt-auto flex flex-wrap gap-2">
                {preview ? (
                  <>
                    <button
                      type="button"
                      aria-expanded={!!previewing}
                      onClick={() => setOpen(previewing ? null : file)}
                      className={`${button} hidden bg-paper sm:inline-flex`}
                    >
                      {previewing ? "Close preview" : "👁 Preview"}
                    </button>
                    <a
                      href={preview}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`${button} inline-flex bg-paper sm:hidden`}
                    >
                      👁 Preview
                    </a>
                  </>
                ) : null}
                {pdf ? (
                  <a
                    href={linkOf(pdf, language)}
                    download
                    aria-label={`${name}, PDF`}
                    className={`${button} inline-flex`}
                  >
                    ⤓ PDF
                  </a>
                ) : null}
                {word ? (
                  <a
                    href={linkOf(word, language)}
                    download
                    aria-label={`${name}, Word`}
                    className={`${button} inline-flex`}
                  >
                    ⤓ Word
                  </a>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
