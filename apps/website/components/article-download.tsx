"use client";

import { useEffect, useId, useRef, useState } from "react";
import { languageName } from "../lib/languages";
import type { LessonDownload } from "./download-panel";

/** The article download's link for the page's switches: `?translation=vi&analysis=1&color=1f4e8c`. */
export function articleLink(
  d: LessonDownload,
  view: { translation: string | null; analysis: boolean; color: string | null; paragraphs?: boolean }
) {
  const url = new URL(d.url);
  if (view.translation) {
    url.searchParams.set("translation", view.translation);
    if (view.paragraphs) url.searchParams.set("layout", "paragraph");
    if (view.color) url.searchParams.set("color", view.color.replace(/^#/, "").toLowerCase());
  }
  if (view.analysis) url.searchParams.set("analysis", "1");
  return url.toString();
}

/**
 * "⬇ Download", beside the article's Translation and Analysis Mode switches (ADR 0013, update 2026-12-05): the passage
 * as the learner reads it right now, as PDF or Word. With the translation on, each sentence's translation comes
 * under it (in the learner's language and colour); with Analysis Mode on, the parts are coloured and lettered; with
 * both, both. The menu says what the file will have.
 */
export function ArticleDownload({
  downloads,
  translation,
  analysis,
  color,
  paragraphs = false,
}: {
  downloads: LessonDownload[];
  /** The language whose translations go in, or null when the translation is off (or has none in that language). */
  translation: string | null;
  analysis: boolean;
  /** The learner's translation colour (`#rrggbb`), or null for the default. */
  color: string | null;
  /** "Paragraph by paragraph": each paragraph's translation under it (otherwise under each sentence). */
  paragraphs?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent) {
        if (e.key !== "Escape") return;
        setOpen(false);
        button.current?.focus();
      } else if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const pdf = downloads.find((d) => d.file === "ARTICLE" && d.format === "PDF");
  const word = downloads.find((d) => d.file === "ARTICLE" && d.format === "DOCX");
  if (!pdf && !word) return null;
  const view = { translation, analysis, color, paragraphs };
  const has = [
    "The passage",
    translation ? `${languageName(translation)} translation under each ${paragraphs ? "paragraph" : "sentence"}` : null,
    analysis ? "Analysis Mode colours and letters" : null,
  ].filter((x): x is string => !!x);
  const link =
    "flex flex-1 items-center justify-center gap-1.5 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-on-accent hover:bg-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

  return (
    <div ref={box} className="relative">
      <button
        ref={button}
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-full border border-line/70 bg-surface py-1.5 pr-4 pl-3.5 text-sm font-medium text-ink shadow-soft hover:border-accent aria-expanded:border-accent aria-expanded:bg-accent-soft"
      >
        <span aria-hidden="true">⬇</span> Download
      </button>
      {open ? (
        <div
          id={menuId}
          role="group"
          aria-label="Download the article"
          className="absolute top-full right-0 z-40 mt-2 flex w-72 flex-col gap-3 rounded-2xl border border-line bg-surface p-4 text-left shadow-xl"
        >
          <div>
            <p className="text-sm font-semibold text-ink">The article as you see it</p>
            <ul className="mt-1.5 flex flex-col gap-1 text-sm text-muted">
              {has.map((h) => (
                <li key={h} className="flex items-start gap-1.5">
                  <span aria-hidden="true" className="text-accent">
                    ✓
                  </span>
                  {h}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted">
              Turn Translation or Analysis Mode on or off to change what’s in it.
            </p>
          </div>
          <div className="flex gap-2">
            {pdf ? (
              <a href={articleLink(pdf, view)} download onClick={() => setOpen(false)} className={link}>
                PDF
              </a>
            ) : null}
            {word ? (
              <a href={articleLink(word, view)} download onClick={() => setOpen(false)} className={link}>
                Word
              </a>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
