"use client";

import type { ReadingLessonQuery } from "@english/graphql";
import { useEffect, useRef } from "react";
import { languageName } from "../lib/languages";

type Lesson = Extract<NonNullable<ReadingLessonQuery["resourceBySlug"]>, { downloads: unknown }>;
export type LessonDownload = Lesson["downloads"][number];

const FILES = [
  { file: "READING_TEST", name: "Reading test", note: "The passage and questions, no answers" },
  { file: "ANSWER_KEY", name: "Answer key", note: "The answers with explanations" },
  { file: "VOCABULARY", name: "Vocabulary", note: "" },
  { file: "ANALYSIS", name: "Analysis Mode", note: "The passage coloured by sentence parts" },
] as const;

/**
 * The lesson's files to download (ADR 0013): the Reading test, its answer key, the vocabulary and the Analysis Mode
 * passage (ADR 0019), each as PDF or Word. The vocabulary comes in the learner's chosen translation language.
 */
export function DownloadMenu({ downloads, language }: { downloads: LessonDownload[]; language: string }) {
  const menu = useRef<HTMLDetailsElement>(null);
  // Closes on a click elsewhere, or Escape.
  useEffect(() => {
    const close = (e: MouseEvent | KeyboardEvent) => {
      const m = menu.current;
      if (!m?.open) return;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !m.contains(e.target as Node)) m.open = false;
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", close);
    };
  }, []);
  if (!downloads.length) return null;
  const link = (d: LessonDownload) =>
    d.file === "VOCABULARY" ? `${d.url}?language=${encodeURIComponent(language)}` : d.url;
  const button =
    "rounded-full border border-line px-2.5 py-0.5 text-xs font-semibold hover:border-accent hover:text-accent";
  return (
    <details ref={menu} className="relative ml-auto shrink-0">
      {/* Just the icon on a phone, so the lesson's tabs keep their room. */}
      <summary
        title="Download"
        className="flex cursor-pointer list-none items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-sm font-semibold text-ink hover:border-accent sm:px-4 [&::-webkit-details-marker]:hidden"
      >
        <span aria-hidden="true">⤓</span> <span className="sr-only sm:not-sr-only">Download</span>
      </summary>
      <ul className="absolute right-0 z-40 mt-2 flex w-72 flex-col gap-1 rounded-2xl border border-line bg-surface p-2 shadow-lg">
        {FILES.map(({ file, name, note }) => {
          const files = downloads.filter((d) => d.file === file);
          if (!files.length) return null;
          return (
            <li key={file} className="flex items-center gap-2 rounded-xl px-3 py-2 hover:bg-paper">
              <span className="flex flex-1 flex-col">
                <span className="text-sm font-semibold">{name}</span>
                <span className="text-xs text-muted">
                  {file === "VOCABULARY" ? `In ${languageName(language)}` : note}
                </span>
              </span>
              {files.map((d) => (
                <a
                  key={d.format}
                  href={link(d)}
                  download
                  aria-label={`${name}, ${d.format === "PDF" ? "PDF" : "Word"}`}
                  className={button}
                >
                  {d.format === "PDF" ? "PDF" : "Word"}
                </a>
              ))}
            </li>
          );
        })}
      </ul>
    </details>
  );
}
