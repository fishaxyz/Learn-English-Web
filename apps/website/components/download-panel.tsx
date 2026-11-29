"use client";

import type { ReadingLessonQuery } from "@english/graphql";
import { useState } from "react";
import { languageName } from "../lib/languages";

type Lesson = Extract<NonNullable<ReadingLessonQuery["resourceBySlug"]>, { downloads: unknown }>;
export type LessonDownload = Lesson["downloads"][number];

/** Each file's card: a bold colour (fill and the text on it), a short line above its name, and its picture. */
const FILES = [
  {
    file: "READING_TEST",
    name: "Reading test",
    kicker: "Practise like the real test",
    icon: "📄",
    note: "The passage and its questions, like an IELTS paper",
    card: "bg-card-indigo text-card-indigo-ink",
  },
  {
    file: "ANSWER_KEY",
    name: "Answer key",
    kicker: "Check how you did",
    icon: "🏆",
    note: "The answers, with explanations",
    card: "bg-card-teal text-card-teal-ink",
  },
  {
    file: "VOCABULARY",
    name: "Vocabulary",
    kicker: "Words to remember",
    icon: "📚",
    note: "",
    card: "bg-card-pink text-card-pink-ink",
  },
  {
    file: "ANALYSIS",
    name: "Analysis Mode",
    kicker: "See how sentences work",
    icon: "🎨",
    note: "The passage coloured by sentence parts",
    card: "bg-card-yellow text-card-yellow-ink",
  },
] as const;

/** A link with its query: the vocabulary in the learner's language, and `inline` for a preview. */
function linkOf(d: LessonDownload, language: string, inline = false) {
  const url = new URL(d.url);
  if (d.file === "VOCABULARY") url.searchParams.set("language", language);
  if (inline) url.searchParams.set("inline", "1");
  return url.toString();
}

/** The card's picture: a big icon on soft rays of light, with a few sparkles. Decorative. */
function Picture({ icon }: { icon: string }) {
  const fade = "radial-gradient(circle, black 30%, transparent 70%)";
  return (
    <div aria-hidden="true" className="relative grid h-32 w-full place-items-center">
      <div
        className="absolute inset-x-6 inset-y-0 rounded-full opacity-25"
        style={{
          background: "repeating-conic-gradient(from 0deg, currentColor 0deg 7deg, transparent 7deg 22deg)",
          maskImage: fade,
          WebkitMaskImage: fade,
        }}
      />
      <span className="absolute top-3 left-[22%] text-sm opacity-80">✦</span>
      <span className="absolute right-[20%] bottom-5 text-base opacity-80">✦</span>
      <span className="absolute top-8 right-[26%] text-xs opacity-60">✦</span>
      <span className="relative text-6xl drop-shadow-[0_6px_10px_rgb(0_0_0_/_0.2)] transition-transform duration-300 group-hover:-translate-y-1 group-hover:-rotate-6">
        {icon}
      </span>
    </div>
  );
}

/**
 * The lesson's Download tab (ADR 0013): a bold card for each file (the Reading test, its answer key, the vocabulary
 * and the Analysis Mode passage), each with a preview of its PDF and buttons to download it as PDF or Word. Previews
 * open inside the card on a computer, and in a new tab on a phone (phones don't show PDFs inside a page).
 */
export function DownloadPanel({ downloads, language }: { downloads: LessonDownload[]; language: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const files = FILES.filter((f) => downloads.some((d) => d.file === f.file));
  if (!files.length) return <p className="text-muted">There are no files to download for this lesson yet.</p>;
  // White pills on every colour, with dark text, so they read the same on each card.
  const pill =
    "items-center gap-1.5 rounded-full bg-white px-4 py-2 text-sm font-bold text-[#23213a] shadow-[0_4px_12px_-4px_rgb(0_0_0_/_0.3)] transition hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";
  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted">
        Preview a file, or download it as a PDF or a Word document to print or study offline.
      </p>
      <ul className="grid gap-5 sm:grid-cols-2">
        {files.map(({ file, name, kicker, icon, note, card }) => {
          const pdf = downloads.find((d) => d.file === file && d.format === "PDF");
          const word = downloads.find((d) => d.file === file && d.format === "DOCX");
          const previewing = open === file && pdf;
          const preview = pdf ? linkOf(pdf, language, true) : null;
          return (
            <li
              key={file}
              aria-label={name}
              className={`group flex flex-col items-center gap-3 rounded-[2rem] p-6 text-center shadow-soft transition hover:shadow-lift ${card} ${
                previewing ? "sm:col-span-2" : ""
              }`}
            >
              <p className="text-sm font-semibold opacity-80">{kicker}</p>
              <h3 className="-mt-2 text-2xl font-extrabold tracking-tight">{name}</h3>
              {previewing && preview ? (
                <div className="flex w-full flex-col gap-2">
                  <iframe
                    title={`${name} preview`}
                    src={preview}
                    className="h-[75vh] w-full rounded-2xl border-4 border-white/70 bg-white"
                  />
                  <a
                    href={preview}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="self-center text-sm font-semibold underline underline-offset-2"
                  >
                    Open the preview in a new tab
                  </a>
                </div>
              ) : (
                <Picture icon={icon} />
              )}
              <p className="max-w-xs text-sm opacity-85">
                {file === "VOCABULARY"
                  ? `Meanings and translations in ${languageName(language)} (change it in Reading settings)`
                  : note}
              </p>
              <div className="mt-auto flex flex-wrap justify-center gap-2 pt-1">
                {preview ? (
                  <>
                    <button
                      type="button"
                      aria-expanded={!!previewing}
                      onClick={() => setOpen(previewing ? null : file)}
                      className={`${pill} hidden sm:inline-flex`}
                    >
                      {previewing ? "Close preview" : "👁 Preview"}
                    </button>
                    <a
                      href={preview}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`${pill} inline-flex sm:hidden`}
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
                    className={`${pill} inline-flex`}
                  >
                    ⤓ PDF
                  </a>
                ) : null}
                {word ? (
                  <a
                    href={linkOf(word, language)}
                    download
                    aria-label={`${name}, Word`}
                    className={`${pill} inline-flex`}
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
