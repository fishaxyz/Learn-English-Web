"use client";

import { ROLES, type Role } from "@english/ui";
import { useEffect, useRef } from "react";
import { languageName } from "../lib/languages";

/** A chunk of the article the learner opened (ADR 0023): where it is, what it says, and what it means. */
export type OpenChunk = {
  /** Its sentence: the block and the sentence's start (code points). */
  blockId: string;
  start: number;
  /** The chunk, code points from the sentence's start, and its Analysis Mode part. */
  sourceStart: number;
  sourceEnd: number;
  role: Role | null;
  english: string;
  /** Its meaning in the learner's language: its piece of the sentence translation, or its chunk translation. */
  meaning: string;
  rect: DOMRect;
  /** Opened by a tap (stays until closed) or by the mouse resting on it (closes when it leaves). */
  pinned: boolean;
  /** The whole sentence (code points into its block), to play it. */
  sentence: { start: number; end: number };
};

const WIDTH = 300;
const PHONE = 640;

/**
 * The chunk card (ADR 0023): with the translation off, pointing at a word (or tapping it on a phone) opens its
 * Analysis Mode chunk: the chunk in its part's colour, the part, and its meaning in the learner's language. A small box
 * beside the chunk on a computer; a sheet at the bottom of a phone's screen.
 */
export function ChunkCard({
  open,
  language,
  onClose,
  onPlaySentence,
  onPointerEnter,
  onPointerLeave,
}: {
  open: OpenChunk;
  language: string;
  onClose: () => void;
  onPlaySentence?: () => void;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);

  // Escape closes; so does a tap elsewhere, or scrolling a computer's popover away.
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
        ...(below + 200 > window.innerHeight ? { bottom: window.innerHeight - rect.top + 8 } : { top: below }),
        width: WIDTH,
      };
  const role = open.role ? ROLES[open.role] : null;

  return (
    <div
      ref={box}
      role="dialog"
      aria-label={`${open.english}: meaning`}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      style={style}
      className={`z-50 flex flex-col gap-2 border border-line bg-surface p-4 font-sans text-sm text-ink shadow-xl ${
        phone ? "fixed inset-x-0 bottom-0 rounded-t-2xl pb-6" : "fixed rounded-2xl"
      }`}
    >
      <div className="flex items-start gap-2">
        {role && open.role ? (
          <span className={`rounded-md px-1.5 text-xs font-bold ${role.mark} ${role.letter}`}>
            {open.role} · {role.name}
          </span>
        ) : null}
        <span className="flex-1" />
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
      <p className={`rounded-lg px-2 py-1 font-reading text-base font-semibold ${role?.mark ?? "bg-paper"}`}>
        {open.english}
      </p>
      <p className="text-xs font-semibold tracking-wide text-muted uppercase">In {languageName(language)}</p>
      <p lang={language} className={`text-base font-semibold ${role?.letter ?? "text-accent"}`}>
        {open.meaning}
      </p>
      {onPlaySentence ? (
        <button
          type="button"
          onClick={onPlaySentence}
          className="mt-1 self-start rounded-full border border-line px-2.5 py-1 text-xs font-semibold hover:border-accent"
        >
          ▶ Play sentence
        </button>
      ) : null}
    </div>
  );
}
