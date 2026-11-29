"use client";

import type { ReadingLessonQuery } from "@english/graphql";
import { useEffect, useRef, useState } from "react";
import { lookupWord, type DictionaryCard } from "../app/reading/[slug]/actions";
import { CLAUSES, clauseLabel, ROLES, type Clause, type Role } from "@english/ui";
import { posLabel } from "../lib/part-of-speech";
import { WiktionaryCredit } from "./wiktionary-credit";

type Lesson = Extract<NonNullable<ReadingLessonQuery["resourceBySlug"]>, { words: unknown }>;
export type LessonWord = Lesson["words"][number];

/** A word the learner opened: its place in the text, as written, and where it is on screen. */
export type OpenWord = {
  word: LessonWord;
  surface: string;
  rect: DOMRect;
  pinned: boolean;
  /** The word's sentence (code points into its block) and the block's text, found when the word was opened. */
  sentence: { start: number; end: number; blockText: string } | null;
};

const WIDTH = 320;
const PHONE = 640;

/** Cards fetched this visit (each word's entry is fetched once). */
const cards = new Map<string, Promise<DictionaryCard | null>>();
const cardFor = (id: string) => {
  let card = cards.get(id);
  if (!card) {
    card = lookupWord(id).catch(() => null);
    cards.set(id, card);
  }
  return card;
};

function Speaker({ url, label }: { url: string | null | undefined; label: string }) {
  return (
    <button
      type="button"
      disabled={!url}
      aria-label={url ? `Hear it, ${label}` : `No ${label} sound yet`}
      title={url ? `Hear it (${label})` : "Not voiced yet"}
      onClick={() => {
        if (url) void new Audio(url).play().catch(() => {});
      }}
      className="rounded-full px-1.5 text-base leading-none hover:bg-accent-soft disabled:opacity-40"
    >
      🔊
    </button>
  );
}

/**
 * The Quick dictionary card (ADR 0014) for a word in the article: the word as written and its part of speech, its
 * base form ("past tense of disrupt"), UK and US pronunciation with their sounds, a short English meaning, and the
 * translation in the learner's language (marked when it's a machine translation). A small box beside the word on a
 * computer; a sheet at the bottom of a phone's screen.
 */
export function QuickDictionaryCard({
  open,
  language,
  onClose,
  onPointerEnter,
  onPointerLeave,
  sentenceTranslation,
  onPlaySentence,
  analysisPart,
}: {
  open: OpenWord;
  language: string;
  onClose: () => void;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
  /** The translation of the word's sentence; undefined when the lesson has none in this language (no button). */
  sentenceTranslation?: string | null;
  /** Plays the word's sentence (lessons with a voice-over). */
  onPlaySentence?: () => void;
  /** With Analysis Mode on (ADR 0019): the part of the sentence the word is in, and its clause. */
  analysisPart?: { role: Role | null; clause: Pick<Clause, "kind" | "role"> | null } | null;
}) {
  const [card, setCard] = useState<DictionaryCard | null | undefined>(undefined);
  const [translating, setTranslating] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const entryId = open.word.entryId;

  // The parent gives each word its own card (a key), so a new word starts empty.
  useEffect(() => {
    let live = true;
    void cardFor(entryId).then((c) => {
      if (live) setCard(c);
    });
    return () => {
      live = false;
    };
  }, [entryId]);

  // Escape closes; so does a tap elsewhere (once the card is open), or scrolling a computer's popover away.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) onClose();
    };
    const onScroll = () => window.innerWidth >= PHONE && onClose();
    const timer = setTimeout(() => document.addEventListener("pointerdown", onDown), 0);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll);
    };
  }, [onClose]);

  const phone = typeof window !== "undefined" && window.innerWidth < PHONE;
  const { rect } = open;
  const below = rect.bottom + 8;
  const style = phone
    ? undefined
    : {
        left: Math.min(Math.max(12, rect.left), window.innerWidth - WIDTH - 12),
        ...(below + 230 > window.innerHeight ? { bottom: window.innerHeight - rect.top + 8 } : { top: below }),
        width: WIDTH,
      };
  const translation = card?.translations.find((t) => t.language === language);
  const ipa = (label: string, value: string | null | undefined, url: string | null | undefined) => (
    <span className="flex items-center gap-1">
      <span className="text-xs font-semibold text-muted">{label}</span>
      <span>{value ?? "—"}</span>
      <Speaker url={url} label={label} />
    </span>
  );

  return (
    <div
      ref={box}
      role="dialog"
      aria-label={`${open.surface}: Quick dictionary`}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      style={style}
      className={`z-50 flex flex-col gap-1.5 border border-line bg-surface p-4 font-sans text-sm text-ink shadow-xl ${
        phone ? "fixed inset-x-0 bottom-0 rounded-t-2xl pb-6" : "fixed rounded-2xl"
      }`}
    >
      <div className="flex items-start gap-2">
        <p className="flex-1 text-base">
          <strong className="font-semibold">{open.surface}</strong>{" "}
          {card ? <span className="text-muted">({posLabel(card.word, card.pos)})</span> : null}
        </p>
        {phone || open.pinned ? (
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="-mt-1 rounded-full px-2 text-lg leading-none text-muted hover:text-ink"
          >
            ×
          </button>
        ) : null}
      </div>
      {card === undefined ? (
        <p className="text-muted">…</p>
      ) : card === null ? (
        <p className="text-muted">This word has no card yet.</p>
      ) : (
        <>
          {open.word.form ? (
            <p className="text-muted">
              {open.word.form} <strong className="font-semibold text-ink">{card.word}</strong>
            </p>
          ) : null}
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            {ipa("UK", card.ipaUk, card.audioUk)}
            {ipa("US", card.ipaUs, card.audioUs)}
          </p>
          {card.definition ? <p>{card.definition}</p> : null}
          {analysisPart ? (
            <p className="rounded-lg bg-paper px-2 py-1 text-xs">
              {analysisPart.role ? (
                <>
                  <span
                    className={`rounded px-1 font-bold ${ROLES[analysisPart.role].mark} ${ROLES[analysisPart.role].letter}`}
                  >
                    {analysisPart.role}
                  </span>{" "}
                  <strong className="font-semibold">{ROLES[analysisPart.role].name}</strong>{" "}
                  <span className="text-muted">– {ROLES[analysisPart.role].meaning}</span>
                </>
              ) : null}
              {analysisPart.clause ? (
                <span className="block text-muted">
                  Inside a {clauseLabel(analysisPart.clause).replace(/^./, (c) => c.toLowerCase())}:{" "}
                  {CLAUSES[analysisPart.clause.kind].meaning}
                </span>
              ) : null}
            </p>
          ) : null}
          {translation ? (
            <p lang={language} className="font-semibold text-accent">
              {translation.text}
              {translation.source === "AI" ? (
                <span className="ml-2 align-middle text-[0.7rem] font-normal text-muted">machine translation</span>
              ) : null}
            </p>
          ) : null}
          {sentenceTranslation !== undefined || onPlaySentence ? (
            <div className="mt-1 flex flex-col gap-1.5 border-t border-line pt-2">
              <div className="flex flex-wrap gap-2">
                {sentenceTranslation !== undefined ? (
                  <button
                    type="button"
                    aria-pressed={translating}
                    onClick={() => setTranslating((t) => !t)}
                    className="rounded-full border border-line px-2.5 py-1 text-xs font-semibold hover:border-accent aria-pressed:border-accent aria-pressed:bg-accent-soft"
                  >
                    🌐 Translate sentence
                  </button>
                ) : null}
                {onPlaySentence ? (
                  <button
                    type="button"
                    onClick={onPlaySentence}
                    className="rounded-full border border-line px-2.5 py-1 text-xs font-semibold hover:border-accent"
                  >
                    ▶ Play sentence
                  </button>
                ) : null}
              </div>
              {translating ? (
                sentenceTranslation ? (
                  <p lang={language} className="text-muted">
                    {sentenceTranslation}
                  </p>
                ) : (
                  <p className="text-muted">This sentence has no translation yet.</p>
                )
              ) : null}
            </div>
          ) : null}
          <WiktionaryCredit word={card.word} className="mt-1" />
        </>
      )}
    </div>
  );
}
