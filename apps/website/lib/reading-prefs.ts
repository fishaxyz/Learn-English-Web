"use client";

import { useSyncExternalStore } from "react";

/** How the text follows the voice-over: the word being spoken, its sentence, or both. */
export type FollowAlong = "word" | "sentence" | "combined";
/**
 * Where translations show: under a sentence the learner taps, under every sentence, or under every paragraph.
 * (Chunk by chunk was removed on 2026-12-05; a saved choice of it falls back to sentence by sentence.)
 */
export type DisplayMode = "on-demand" | "sentence" | "paragraph";

export type ReadingPrefs = {
  follow: FollowAlong;
  translate: boolean;
  language: string;
  display: DisplayMode;
  autoScroll: boolean;
  /** Tapping (or hovering) a word opens its Quick dictionary card (ADR 0014). */
  quickDictionary: boolean;
  /** Analysis Mode (ADR 0019): the article's sentences coloured by their parts, clauses in brackets. */
  analysis: boolean;
  /** Shadowing (ADR 0024): listen and repeat. No translations or meaning cards; a tap on a sentence plays it. */
  shadowing: boolean;
  /** The sentence translations' text colour (`#rrggbb`); null for the theme's own (#1f4e8c, lighter in dark mode). */
  translationColor: string | null;
  /** The Questions tab on a computer: the passage's share of the width, in per cent (the questions take the rest). */
  questionsSplit: number;
};

/** Translation languages offered (BCP 47 codes). */
export const TRANSLATION_LANGUAGES = ["vi", "fr", "de"] as const;

export const FOLLOW_LABEL: Record<FollowAlong, string> = {
  word: "Word by word",
  sentence: "Sentence by sentence",
  combined: "Combined",
};
export const DISPLAY_LABEL: Record<DisplayMode, string> = {
  "on-demand": "On demand",
  sentence: "Sentence by sentence",
  paragraph: "Paragraph by paragraph",
};

const KEY = "learn-english-web:reading-prefs";
const OLD_KEY = "learn-english-web:follow-along";
const DEFAULTS: ReadingPrefs = {
  follow: "word",
  translate: false,
  language: "vi",
  display: "sentence",
  autoScroll: true,
  quickDictionary: true,
  analysis: false,
  shadowing: false,
  translationColor: null,
  questionsSplit: 40,
};

/** How narrow either side of the Questions tab may get, in per cent of its width. */
export const SPLIT_MIN = 25;
export const SPLIT_MAX = 75;
export const clampSplit = (value: number) => Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, Math.round(value)));
const listeners = new Set<() => void>();
let cache: ReadingPrefs | null = null;

/** Translation colours offered as swatches (the first is the default); any other can be picked too. */
export const TRANSLATION_COLORS = ["#1f4e8c", "#1e6b4f", "#5b3fa0", "#8a4b12", "#b42318", "#5f6470"] as const;
const isColor = (value: unknown): value is string => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);

const oneOf = <T extends string>(value: unknown, options: Record<T, string>, fallback: T): T =>
  typeof value === "string" && value in options ? (value as T) : fallback;

function read(): ReadingPrefs {
  if (cache) return cache;
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<ReadingPrefs> | null;
    const oldFollow = localStorage.getItem(OLD_KEY); // the first version kept only this
    cache = {
      follow: oneOf(stored?.follow ?? oldFollow, FOLLOW_LABEL, DEFAULTS.follow),
      translate: typeof stored?.translate === "boolean" ? stored.translate : DEFAULTS.translate,
      language: (TRANSLATION_LANGUAGES as readonly string[]).includes(stored?.language ?? "")
        ? (stored?.language as string)
        : DEFAULTS.language,
      display: oneOf(stored?.display, DISPLAY_LABEL, DEFAULTS.display),
      autoScroll: typeof stored?.autoScroll === "boolean" ? stored.autoScroll : DEFAULTS.autoScroll,
      quickDictionary: typeof stored?.quickDictionary === "boolean" ? stored.quickDictionary : DEFAULTS.quickDictionary,
      analysis: typeof stored?.analysis === "boolean" ? stored.analysis : DEFAULTS.analysis,
      shadowing: typeof stored?.shadowing === "boolean" ? stored.shadowing : DEFAULTS.shadowing,
      translationColor: isColor(stored?.translationColor) ? stored.translationColor : DEFAULTS.translationColor,
      questionsSplit:
        typeof stored?.questionsSplit === "number" && Number.isFinite(stored.questionsSplit)
          ? clampSplit(stored.questionsSplit)
          : DEFAULTS.questionsSplit,
    };
  } catch {
    cache = DEFAULTS; // storage blocked (private mode) or corrupt: the defaults, never a crash
  }
  return cache;
}

function update(change: Partial<ReadingPrefs>) {
  cache = { ...read(), ...change };
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    // Blocked: the choice still holds for this visit.
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      cache = null;
      listener();
    }
  };
  window.addEventListener("storage", onStorage); // other tabs
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** The learner's reading settings, remembered in this browser; the defaults on the server and first render. */
export function useReadingPrefs(): [ReadingPrefs, (change: Partial<ReadingPrefs>) => void] {
  return [useSyncExternalStore(subscribe, read, () => DEFAULTS), update];
}
