"use client";

import { AnalysisLegend, RichTextRenderer, type BlockExtras, type SpeakerNames, ROLE_ORDER, ROLES } from "@english/ui";
import {
  isValidElement,
  cloneElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { EXAMPLE_TRANSLATIONS } from "../lib/example-translations";
import { languageName } from "../lib/languages";
import { clampSplit, SPLIT_MAX, SPLIT_MIN, useReadingPrefs } from "../lib/reading-prefs";
import { blockById, blockText, pointInText, rangeForSpan, sentenceAt, sentencesOf } from "../lib/text-spans";
import { ReadingSettingsDialog, Switch } from "./reading-settings";
import {
  analysisInserts,
  countSentences,
  partAt,
  useAnalysisHighlights,
  type SentenceAnalysis,
} from "./analysis-marks";
import { AudioPlayer, type PlayerHandle, type Track } from "./audio-player";
import { chunkedChildren, type Chunk, type ChunkTranslations } from "./chunk-blocks";
import { linkAt, showLink, type TranslationLinks } from "./translation-links";
import { LexicalItemPopover, LexicalPanel, type LexicalItem } from "./lexical-panel";
import { lexicalSpots, spotAt, useLexicalHighlights } from "./lexical-marks";
import { DownloadPanel, type LessonDownload } from "./download-panel";
import { ArticleDownload } from "./article-download";
import { QuickDictionaryCard, type LessonWord, type OpenWord } from "./quick-dictionary";
import { ChunkCard, type OpenChunk } from "./chunk-card";

const SENTENCE_HIGHLIGHT = "sentence-hover";
const WORD_HIGHLIGHT = "dictionary-word";
/** How long the pointer rests on a word before its card opens, and lingers away before a hover card closes. */
const HOVER_OPEN_MS = 350;
const HOVER_CLOSE_MS = 250;
/**
 * Chunk cards (ADR 0023) open when the mouse rests on a phrase. Turned off for now at the owner's request
 * (2026-12-05): pointing no longer lights a chunk or opens its card; a tap on a phone still does. Set to true to bring
 * hovering back.
 */
const CHUNK_CARD_HOVER = false;
/** Shadowing (ADR 0024) is built but hidden for now: set to true to show its switch again. */
const SHADOWING_SHOWN = false;
type HighlightRegistry = { set(name: string, h: unknown): void; delete(name: string): void };
const highlightRegistry = (): HighlightRegistry | null =>
  typeof CSS !== "undefined" && "highlights" in CSS
    ? (CSS as unknown as { highlights: HighlightRegistry }).highlights
    : null;

type Tab = "article" | "questions" | "vocabulary" | "downloads";

/** A conversation turn ("HOST1: …") keeps its own layout: its label must stay hidden in the text. */
const HOST = /^\s*HOST\s?[12]\s*:/i;

/** Sentence translations by language, then by `${blockId}:${start}` of the sentence. */
export type Translations = Record<string, Record<string, string>>;

/** For reviewing the layout before lessons have translations: an example translation, or a marked stand-in. */
function example(language: string, text: string, span: { start: number; end: number }) {
  const sentence = [...text].slice(span.start, span.end).join("").replace(/\s+/g, " ");
  return EXAMPLE_TRANSLATIONS[sentence]?.[language] ?? placeholder(language, sentence);
}

function placeholder(language: string, sentence: string) {
  const words = sentence.split(/\s+/);
  const start = words.slice(0, 6).join(" ") + (words.length > 6 ? "…" : "");
  return `[${languageName(language)} translation of “${start}”]`;
}

/** What the learner should know about the translation they turned on (in Reading settings). */
function TranslationNote({ available, preview, chunks }: { available: boolean; preview: boolean; chunks: boolean }) {
  const [prefs] = useReadingPrefs();
  const name = languageName(prefs.language);
  const note =
    !prefs.translate || prefs.shadowing
      ? null
      : preview
        ? "Preview: example translations. Sentences without an example show a stand-in in brackets."
        : prefs.display === "chunks"
          ? chunks
            ? "Each chunk's translation is beneath it. Point at a chunk (or tap it) to see which words go together."
            : `There’s no chunk-by-chunk ${name} translation for this lesson yet${available ? ": here are whole sentences." : "."}`
          : !available
            ? `There’s no ${name} translation for this lesson yet.`
            : prefs.display === "on-demand"
              ? "Tap a sentence to see its translation."
              : null;
  return note ? <p className="font-sans text-sm text-muted">{note}</p> : null;
}

/**
 * The reading page's tabs: the article itself, its questions, and its lexical vocabulary. Every panel stays
 * mounted, so the voice-over keeps playing and answers are kept while the learner switches.
 *
 * The article is clean text (AGENTS.md §7: an interactive island in a server-rendered page): a tap on a sentence
 * plays it; the lesson's keywords, idioms and structures are studied in the Lexical Vocabulary tab (ADR 0010).
 */
export function ReadingExperience({
  body,
  lexicalItems,
  downloads = [],
  words = [],
  tracks = [],
  speakers,
  questions,
  questionCount = 0,
  translations = {},
  previewTranslations = false,
  analysis = [],
  chunkTranslations = {},
  translationLinks = {},
  quickDictionary = false,
}: {
  body: unknown;
  lexicalItems: LexicalItem[];
  /** The lesson's files to download (ADR 0013). */
  downloads?: LessonDownload[];
  /** The words with Quick dictionary cards (ADR 0014). */
  words?: LessonWord[];
  tracks?: Track[];
  /** For conversations: the names shown instead of HOST1/HOST2. */
  speakers?: SpeakerNames;
  /** The exercises, rendered by the page (they grade on the server). */
  questions?: ReactNode;
  questionCount?: number;
  /** Approved sentence translations, by language and sentence place (`blockId:start`). */
  translations?: Translations;
  /** Shows marked stand-ins where translations will go, to review the layout. */
  previewTranslations?: boolean;
  /** Approved sentence analyses, for Analysis Mode (ADR 0019). */
  analysis?: SentenceAnalysis[];
  /** Chunk-by-chunk translations (ADR 0021), by language and sentence. */
  chunkTranslations?: ChunkTranslations;
  /** Each translation's chunk links (ADR 0022), by language and sentence. */
  translationLinks?: TranslationLinks;
  /** The Quick dictionary card on the article's words (ADR 0014): off for now, the owner's choice. */
  quickDictionary?: boolean;
}) {
  const [prefs, update] = useReadingPrefs();
  // Shadowing (ADR 0024) turns every translation aid off without forgetting the learner's Translation choice.
  // Hidden for now: a learner who turned it on before reads normally until it comes back.
  const shadowing = SHADOWING_SHOWN && prefs.shadowing;
  const translateOn = prefs.translate && !shadowing;
  const [shown, setShown] = useState<Set<string>>(() => new Set());
  const top = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<Tab>("article");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const player = useRef<PlayerHandle>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // The lesson's lexical items, highlighted in the article (ADR 0031); a tap opens the item's card. Analysis Mode
  // colours the same text, so the highlights rest while it's on.
  const spots = useMemo(() => lexicalSpots(body, lexicalItems), [body, lexicalItems]);
  const lexicalOn = spots.length > 0 && !(prefs.analysis && analysis.length > 0);
  const [openItem, setOpenItem] = useState<{ id: string; rect: { top: number; bottom: number; left: number } } | null>(
    null
  );
  const closeItem = useCallback(() => setOpenItem(null), []);
  /** The item the keyword popup's "See more detail" asked the Lexical Vocabulary tab to show (`at` counts the asks). */
  const [lexicalFocus, setLexicalFocus] = useState<{ id: string; at: number } | null>(null);
  /** The highlighted item under a point, with where it is on screen. */
  function itemUnder(x: number, y: number) {
    const container = text.current;
    const at = lexicalOn && container ? pointInText(container, x, y) : null;
    const spot = at ? spotAt(spots, at.blockId, at.offset) : null;
    const rect =
      spot && container ? rangeForSpan(container, spot.blockId, spot.start, spot.end)?.getBoundingClientRect() : null;
    return spot && rect ? { id: spot.id, rect: { top: rect.top, bottom: rect.bottom, left: rect.left } } : null;
  }

  // With a voice-over, a sentence can be heard on its own: hover colours it, a click plays it.
  const canHearSentences = tracks.some((t) => t.wordTimings.length > 0);
  const hovered = useRef<string | null>(null);

  function sentenceUnder(x: number, y: number) {
    const container = text.current;
    const at = container ? pointInText(container, x, y) : null;
    const block = container && at ? blockById(container, at.blockId) : null;
    const span = block && at ? sentenceAt(blockText(block), at.offset) : null;
    return at && span ? { blockId: at.blockId, ...span } : null;
  }

  function showHover(sentence: { blockId: string; start: number; end: number } | null) {
    const key = sentence ? `${sentence.blockId}:${sentence.start}` : null;
    if (key === hovered.current) return;
    hovered.current = key;
    const registry = highlightRegistry();
    const Highlight = (window as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
    const range =
      sentence && text.current ? rangeForSpan(text.current, sentence.blockId, sentence.start, sentence.end) : null;
    if (registry && Highlight && range) registry.set(SENTENCE_HIGHLIGHT, new Highlight(range));
    else registry?.delete(SENTENCE_HIGHLIGHT);
  }
  useEffect(() => () => highlightRegistry()?.delete(SENTENCE_HIGHLIGHT), []);

  // The Quick dictionary (ADR 0014): a word with a card opens it, on a tap, or when the mouse rests on it.
  const wordsByBlock = useMemo(() => {
    const map = new Map<string, LessonWord[]>();
    for (const w of words) map.set(w.blockId, [...(map.get(w.blockId) ?? []), w]);
    return map;
  }, [words]);
  const dictionaryOn = quickDictionary && prefs.quickDictionary && words.length > 0 && !shadowing;
  const [openWord, setOpenWord] = useState<OpenWord | null>(null);
  const timers = useRef<{ open?: number; close?: number }>({});
  const hoveredWord = useRef<string | null>(null);

  /**
   * The word (or phrase: "relied on", "took … away", ADR 0018) under the pointer: its first part, its parts' ranges
   * (all underlined together), the text as written, where it is on screen, and its sentence.
   */
  function wordUnder(x: number, y: number) {
    const container = text.current;
    const at = container ? pointInText(container, x, y) : null;
    if (!container || !at) return null;
    const inBlock = wordsByBlock.get(at.blockId) ?? [];
    const word = inBlock.find((w) => w.start <= at.offset && at.offset <= w.end);
    const range = word ? rangeForSpan(container, word.blockId, word.start, word.end) : null;
    // The caret lands on the nearest letter: make sure the pointer is really over the word.
    const rect = range
      ? [...range.getClientRects()].find(
          (r) => x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1
        )
      : null;
    const block = blockById(container, at.blockId);
    if (!word || !range || !rect || !block) return null;
    const parts =
      word.phraseStart == null
        ? [word]
        : inBlock.filter((w) => w.phraseStart === word.phraseStart && w.entryId === word.entryId);
    const ranges = parts.flatMap((p) => (p === word ? [range] : [rangeForSpan(container, p.blockId, p.start, p.end)]));
    const whole = blockText(block);
    const letters = [...whole];
    const surface = parts.map((p) => letters.slice(p.start, p.end).join("")).join(" … ");
    const first = parts[0] ?? word;
    const span = sentenceAt(whole, first.start);
    return {
      word: first,
      surface,
      rect,
      ranges: ranges.filter((r): r is Range => r !== null),
      sentence: span ? { ...span, blockText: whole } : null,
    };
  }

  function markWord(ranges: Range[] | null, key: string | null) {
    if (key === hoveredWord.current) return;
    hoveredWord.current = key;
    const registry = highlightRegistry();
    const Highlight = (window as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
    if (registry && Highlight && ranges?.length) registry.set(WORD_HIGHLIGHT, new Highlight(...ranges));
    else registry?.delete(WORD_HIGHLIGHT);
  }
  useEffect(() => () => highlightRegistry()?.delete(WORD_HIGHLIGHT), []);

  const clearTimers = () => {
    window.clearTimeout(timers.current.open);
    window.clearTimeout(timers.current.close);
  };
  const closeCard = useCallback(() => {
    window.clearTimeout(timers.current.open);
    window.clearTimeout(timers.current.close);
    setOpenWord(null);
  }, []);
  /** A card opened by hovering closes when the pointer leaves the word and the card; a tapped one stays. */
  const closeHoverSoon = () => {
    window.clearTimeout(timers.current.close);
    timers.current.close = window.setTimeout(
      () => setOpenWord((now) => (now && !now.pinned ? null : now)),
      HOVER_CLOSE_MS
    );
  };
  useEffect(() => () => clearTimers(), []);

  /**
   * The open word's sentence, for its card: its translation (when the lesson has translations in this language) and
   * a way to play it (with a voice-over). A tap on a word opens its card, so these keep the sentence one tap away.
   */
  /** The translation of the open word's sentence; undefined when the lesson has none in this language. */
  function sentenceTranslationOf(open: OpenWord) {
    const span = open.sentence;
    if (!span || !(hasTranslations || previewTranslations)) return undefined;
    return translationOf(open.word.blockId, span.blockText, span);
  }

  /** Plays the open word's sentence (from its card). */
  function playOpenSentence() {
    const span = openWord?.sentence;
    if (!openWord || !span) return;
    const played = player.current?.playSpan(openWord.word.blockId, span.start, span.end);
    setNotice(played ? null : "This voice can’t play single sentences. Choose another voice above.");
  }

  // Chunk links (ADR 0022): a chunk and its piece of the translation light up together, where the translation shows.
  const linkKey = useRef<string | null>(null);
  function linksOf(key: string) {
    if (!translateOn || prefs.display === "chunks") return undefined;
    if (prefs.display === "on-demand" && !shown.has(key)) return undefined;
    return translationLinks[prefs.language]?.[key];
  }
  function lightLink(x: number, y: number, target: EventTarget | null) {
    const found = text.current ? linkAt(text.current, x, y, target, linksOf) : null;
    const key = found ? `${found.blockId}:${found.start}:${found.link.sourceStart}` : null;
    if (key === linkKey.current) return;
    linkKey.current = key;
    showLink(text.current, found);
  }
  useEffect(() => () => showLink(null, null), []);

  // Chunk cards (ADR 0023): with the translation off, a word opens its Analysis Mode chunk and what the chunk means.
  const chunkCardsOn =
    !translateOn &&
    !shadowing &&
    !dictionaryOn &&
    (Object.keys(translationLinks[prefs.language] ?? {}).length > 0 ||
      Object.keys(chunkTranslations[prefs.language] ?? {}).length > 0);
  const [openChunk, setOpenChunk] = useState<OpenChunk | null>(null);
  const chunkTimers = useRef<{ open?: number; close?: number }>({});
  const litChunk = useRef<string | null>(null);
  const pointerKind = useRef<string>("mouse");

  /** The chunk under the pointer that has a meaning: its linked piece of the sentence translation, or its chunk translation. */
  function chunkUnder(x: number, y: number): Omit<OpenChunk, "pinned"> | null {
    const container = text.current;
    const at = container ? pointInText(container, x, y) : null;
    const block = container && at ? blockById(container, at.blockId) : null;
    if (!container || !at || !block) return null;
    const whole = blockText(block);
    const sentence = sentenceAt(whole, at.offset);
    if (!sentence) return null;
    const key = `${at.blockId}:${sentence.start}`;
    const inSentence = at.offset - sentence.start;
    const link = translationLinks[prefs.language]?.[key]?.find(
      (l) => l.sourceStart <= inSentence && inSentence < l.sourceEnd
    );
    const translation = translations[prefs.language]?.[key];
    const chunk = chunkTranslations[prefs.language]?.[key]?.find((c) => c.start <= inSentence && inSentence < c.end);
    const piece =
      link && translation
        ? {
            sourceStart: link.sourceStart,
            sourceEnd: link.sourceEnd,
            role: link.role ?? null,
            meaning: [...translation].slice(link.targetStart, link.targetEnd).join(""),
          }
        : chunk
          ? { sourceStart: chunk.start, sourceEnd: chunk.end, role: chunk.role, meaning: chunk.text }
          : null;
    if (!piece || !piece.meaning.trim()) return null;
    const range = rangeForSpan(
      container,
      at.blockId,
      sentence.start + piece.sourceStart,
      sentence.start + piece.sourceEnd
    );
    // The caret lands on the nearest letter: make sure the pointer is really over the chunk.
    const rect = range
      ? [...range.getClientRects()].find(
          (r) => x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1
        )
      : null;
    if (!rect) return null;
    return {
      blockId: at.blockId,
      start: sentence.start,
      ...piece,
      english: [...whole]
        .slice(sentence.start + piece.sourceStart, sentence.start + piece.sourceEnd)
        .join("")
        .replace(/\s+/g, " ")
        .trim(),
      rect,
      sentence: { start: sentence.start, end: sentence.end },
    };
  }
  const chunkId = (c: Pick<OpenChunk, "blockId" | "start" | "sourceStart">) =>
    `${c.blockId}:${c.start}:${c.sourceStart}`;

  /** Lights up a chunk in its part's colour (or clears it). */
  function lightChunk(c: Omit<OpenChunk, "pinned"> | null) {
    const key = c ? chunkId(c) : null;
    if (key === litChunk.current) return;
    litChunk.current = key;
    showLink(
      text.current,
      c
        ? {
            blockId: c.blockId,
            start: c.start,
            link: { sourceStart: c.sourceStart, sourceEnd: c.sourceEnd, targetStart: 0, targetEnd: 0, role: c.role },
          }
        : null
    );
  }
  const closeChunk = useCallback(() => {
    window.clearTimeout(chunkTimers.current.open);
    window.clearTimeout(chunkTimers.current.close);
    setOpenChunk(null);
  }, []);
  const closeChunkSoon = () => {
    window.clearTimeout(chunkTimers.current.close);
    chunkTimers.current.close = window.setTimeout(
      () => setOpenChunk((now) => (now && !now.pinned ? null : now)),
      HOVER_CLOSE_MS
    );
  };
  // The open card's chunk stays lit; closing it (or turning the translation on) clears it.
  useEffect(() => {
    lightChunk(chunkCardsOn ? openChunk : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chunkCardsOn, openChunk]);
  useEffect(
    () => () => {
      window.clearTimeout(chunkTimers.current.open);
      window.clearTimeout(chunkTimers.current.close);
    },
    []
  );

  /** Plays the open chunk's sentence (from its card). */
  function playChunkSentence() {
    if (!openChunk) return;
    const played = player.current?.playSpan(openChunk.blockId, openChunk.sentence.start, openChunk.sentence.end);
    setNotice(played ? null : "This voice can’t play single sentences. Choose another voice above.");
  }

  /** Hovering with the translation off: the chunk lights up at once, and its card opens when the mouse rests. */
  function hoverChunk(x: number, y: number) {
    const found = chunkUnder(x, y);
    if (!found) {
      window.clearTimeout(chunkTimers.current.open);
      lightChunk(openChunk);
      if (openChunk && !openChunk.pinned) closeChunkSoon();
      return false;
    }
    lightChunk(found);
    showHover(null);
    window.clearTimeout(chunkTimers.current.close);
    if (openChunk && chunkId(openChunk) === chunkId(found)) return true;
    window.clearTimeout(chunkTimers.current.open);
    chunkTimers.current.open = window.setTimeout(
      () => setOpenChunk((now) => (now?.pinned ? now : { ...found, pinned: false })),
      HOVER_OPEN_MS
    );
    return true;
  }

  function onTextPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType !== "mouse") return;
    // A highlighted item can be clicked: show it.
    if (lexicalOn && text.current) text.current.style.cursor = itemUnder(e.clientX, e.clientY) ? "pointer" : "";
    if (chunkCardsOn && CHUNK_CARD_HOVER && hoverChunk(e.clientX, e.clientY)) return;
    lightLink(e.clientX, e.clientY, e.target);
    const found = dictionaryOn ? wordUnder(e.clientX, e.clientY) : null;
    if (found) {
      const key = `${found.word.blockId}:${found.word.start}`;
      markWord(found.ranges, key);
      showHover(null);
      window.clearTimeout(timers.current.close);
      if (openWord && `${openWord.word.blockId}:${openWord.word.start}` === key) return;
      window.clearTimeout(timers.current.open);
      timers.current.open = window.setTimeout(() => {
        setOpenWord((now) =>
          now?.pinned
            ? now
            : { word: found.word, surface: found.surface, rect: found.rect, pinned: false, sentence: found.sentence }
        );
      }, HOVER_OPEN_MS);
      return;
    }
    markWord(null, null);
    window.clearTimeout(timers.current.open);
    if (openWord && !openWord.pinned) closeHoverSoon();
    if (canHearSentences) showHover(sentenceUnder(e.clientX, e.clientY));
  }

  function onTextClick(e: MouseEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest("button, a")) return;
    // A tap shows a chunk's link too (phones have no hover).
    lightLink(e.clientX, e.clientY, e.target);
    if (window.getSelection()?.toString()) return; // they're selecting text, not tapping
    if ((e.target as HTMLElement).closest("[data-extra]")) return; // a translation, not the lesson text
    const item = itemUnder(e.clientX, e.clientY);
    if (item) {
      clearTimers();
      setOpenWord(null);
      setOpenItem(item);
      return;
    }
    const word = dictionaryOn ? wordUnder(e.clientX, e.clientY) : null;
    if (word) {
      clearTimers();
      setOpenWord({ word: word.word, surface: word.surface, rect: word.rect, pinned: true, sentence: word.sentence });
      return;
    }
    // On a phone (no hover), a tap on a chunk opens its card; the card's ▶ plays the sentence.
    const chunk = chunkCardsOn && pointerKind.current !== "mouse" ? chunkUnder(e.clientX, e.clientY) : null;
    if (chunk) {
      window.clearTimeout(chunkTimers.current.open);
      window.clearTimeout(chunkTimers.current.close);
      setOpenChunk({ ...chunk, pinned: true });
      return;
    }
    const tapped = sentenceUnder(e.clientX, e.clientY);
    if (tapped && translateOn && prefs.display === "on-demand") {
      const key = `${tapped.blockId}:${tapped.start}`;
      setShown((now) => {
        const next = new Set(now);
        if (!next.delete(key)) next.add(key);
        return next;
      });
    }
    if (canHearSentences) {
      const sentence = tapped;
      if (sentence) {
        const played = player.current?.playSpan(sentence.blockId, sentence.start, sentence.end);
        setNotice(played ? null : "This voice can’t play single sentences. Choose another voice above.");
      }
    }
  }

  // Translations, placed by the display mode: after a tapped sentence, or after every sentence.
  const byLanguage = translations[prefs.language] ?? {};
  const hasTranslations = Object.keys(byLanguage).length > 0;
  const translationOf = (blockId: string, text: string, span: { start: number; end: number }) =>
    byLanguage[`${blockId}:${span.start}`] ?? (previewTranslations ? example(prefs.language, text, span) : null);
  const lang = prefs.language;
  // Chunk by chunk (ADR 0021): each language's chunk translations, by block and sentence start.
  const chunksHere = useMemo(() => {
    const out: Record<string, Record<number, Chunk[]>> = {};
    for (const [key, chunks] of Object.entries(chunkTranslations[lang] ?? {})) {
      const cut = key.lastIndexOf(":");
      (out[key.slice(0, cut)] ??= {})[Number(key.slice(cut + 1))] = chunks;
    }
    return out;
  }, [chunkTranslations, lang]);
  const hasChunks = Object.keys(chunksHere).length > 0;
  const chunkMode = translateOn && prefs.display === "chunks" && hasChunks;
  // Analysis Mode (ADR 0019): the parts' letters and the clauses' brackets go in the text, their colours on top.
  const analysisOn = prefs.analysis && analysis.length > 0;
  const sentenceCount = useMemo(() => countSentences(body), [body]);
  const analysisByBlock = useMemo(() => {
    const map = new Map<string, SentenceAnalysis[]>();
    for (const a of analysis) map.set(a.blockId, [...(map.get(a.blockId) ?? []), a]);
    return map;
  }, [analysis]);
  useAnalysisHighlights(text, analysis, analysisOn && tab === "article", [translateOn, prefs.display, shown, lang]);
  useLexicalHighlights(text, spots, lexicalOn && tab === "article", [translateOn, prefs.display, shown, lang]);
  const extras: BlockExtras | undefined =
    !translateOn && !analysisOn
      ? undefined
      : {
          insertAfter: (blockId, text) => {
            const out = new Map<number, ReactNode>();
            if (analysisOn) {
              for (const [at, nodes] of analysisInserts(analysisByBlock.get(blockId) ?? [])) out.set(at, nodes);
            }
            if (!translateOn) return out;
            for (const span of sentencesOf(text)) {
              if (prefs.display === "on-demand" && !shown.has(`${blockId}:${span.start}`)) continue;
              const t = translationOf(blockId, text, span);
              if (t)
                out.set(
                  span.end,
                  <>
                    {out.get(span.end)}
                    <span
                      data-extra=""
                      data-translation={`${blockId}:${span.start}`}
                      lang={lang}
                      className="my-2 block border-l-2 border-accent/40 pl-3 font-sans text-base leading-relaxed text-[var(--translation-ink,var(--color-tag-blue))]"
                    >
                      {t}
                    </span>
                  </>
                );
            }
            return out;
          },
          // Chunk by chunk (ADR 0021): a paragraph with chunk translations is laid out again, chunk over translation.
          wrap: (blockId, text, block) => {
            const chunks = chunkMode ? chunksHere[`${blockId}`] : undefined;
            if (!chunks || !isValidElement(block) || HOST.test(text)) return block;
            return cloneElement(
              block,
              undefined,
              chunkedChildren(
                text,
                (start) => chunks[start],
                (span) => translationOf(blockId, text, span),
                lang
              )
            );
          },
        };

  /**
   * Each tab's own colour (the theme's pastels): the pastel, with no outline, when closed, and a deep fill of the
   * same hue with light text when open, so both stand out from the page.
   * Classes are written out whole so Tailwind finds them.
   */
  const TAB_TINT: Record<Tab, string> = {
    article:
      "border-transparent bg-pastel-lilac text-pastel-lilac-ink aria-selected:border-pastel-lilac-ink aria-selected:bg-pastel-lilac-ink",
    questions:
      "border-transparent bg-pastel-sky text-pastel-sky-ink aria-selected:border-pastel-sky-ink aria-selected:bg-pastel-sky-ink",
    vocabulary:
      "border-transparent bg-pastel-mint text-pastel-mint-ink aria-selected:border-pastel-mint-ink aria-selected:bg-pastel-mint-ink",
    downloads:
      "border-transparent bg-pastel-butter text-pastel-butter-ink aria-selected:border-pastel-butter-ink aria-selected:bg-pastel-butter-ink",
  };
  /** Each tab's icon, its name, and a shorter one where a phone needs it ("Vocabulary"). */
  const tabs: { id: Tab; icon: string; label: string; short?: string; count?: number }[] = [
    { id: "article", icon: "📖", label: "Article" },
    { id: "questions", icon: "📝", label: "Questions", count: questionCount },
    { id: "vocabulary", icon: "📚", label: "Lexical Vocabulary", short: "Vocabulary", count: lexicalItems.length },
    // The lesson's files (ADR 0013): one card each, with a preview.
    ...(downloads.length
      ? [
          {
            id: "downloads" as const,
            icon: "📥",
            label: "Download",
            // The article download sits beside the article's switches, not in this tab.
            count: new Set(downloads.filter((d) => d.file !== "ARTICLE").map((d) => d.file)).size,
          },
        ]
      : []),
  ];

  function choose(next: Tab) {
    // The voice-over belongs to the article: its bar hides on the other tabs, so it stops there too.
    if (next !== "article") player.current?.pause();
    setTab(next);
    setNotice(null);
    // When the learner has scrolled down the article, the new tab starts at its top.
    const at = top.current?.getBoundingClientRect().top ?? 0;
    if (at < 0) top.current?.scrollIntoView({ block: "start" });
  }

  /** The keyword popup's "See more detail": its item's full card in the Lexical Vocabulary tab. */
  function seeMoreDetail() {
    const id = openItem?.id;
    closeItem();
    choose("vocabulary");
    if (id) setLexicalFocus((now) => ({ id, at: (now?.at ?? 0) + 1 }));
  }

  function onTabKey(e: ReactKeyboardEvent<HTMLDivElement>) {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const at = tabs.findIndex((t) => t.id === tab);
    const next = tabs[(at + step + tabs.length) % tabs.length];
    if (!next) return;
    choose(next.id);
    document.getElementById(`tab-${next.id}`)?.focus();
  }

  // The Questions tab's divider: the passage's share of the width while dragging, saved when the drag ends.
  const questionsPanel = useRef<HTMLDivElement>(null);
  const [dragSplit, setDragSplit] = useState<number | null>(null);
  const split = dragSplit ?? prefs.questionsSplit;
  const splitAt = (clientX: number) => {
    const box = questionsPanel.current?.getBoundingClientRect();
    return box && box.width ? clampSplit(((clientX - box.left) / box.width) * 100) : split;
  };
  function setSplitFor(value: number, save: boolean) {
    if (save) {
      setDragSplit(null);
      update({ questionsSplit: clampSplit(value) });
    } else setDragSplit(clampSplit(value));
  }
  function startResize(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.setAttribute("data-dragging", "");
    setSplitFor(splitAt(e.clientX), false);
  }
  function moveResize(e: React.PointerEvent<HTMLDivElement>) {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) setSplitFor(splitAt(e.clientX), false);
  }
  function endResize(e: React.PointerEvent<HTMLDivElement>) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    e.currentTarget.releasePointerCapture(e.pointerId);
    e.currentTarget.removeAttribute("data-dragging");
    setSplitFor(splitAt(e.clientX), true);
  }
  function onSplitKey(e: ReactKeyboardEvent<HTMLDivElement>) {
    const next =
      e.key === "ArrowLeft"
        ? split - 2
        : e.key === "ArrowRight"
          ? split + 2
          : e.key === "Home"
            ? SPLIT_MIN
            : e.key === "End"
              ? SPLIT_MAX
              : e.key === "Enter"
                ? 40
                : null;
    if (next === null) return;
    e.preventDefault();
    setSplitFor(next, true);
  }

  /** The article's switches, on the Article tab: on the right of the line under the listening bar. */
  const pill = "flex rounded-full border border-line/70 bg-surface py-1.5 pr-1.5 pl-4 shadow-soft [&>button]:w-full";
  const articleSwitches = (
    <>
      <span className={pill}>
        <Switch
          label="Translation"
          on={translateOn}
          onChange={(translate) => {
            closeChunk();
            // Turning the translation on ends Shadowing.
            update(translate ? { translate, shadowing: false } : { translate });
          }}
        />
      </span>
      {SHADOWING_SHOWN ? (
        <span className={pill}>
          <Switch
            label="Shadowing"
            on={shadowing}
            onChange={(on) => {
              closeChunk();
              closeCard();
              setShown(new Set());
              update({ shadowing: on });
            }}
          />
        </span>
      ) : null}
      {analysis.length ? (
        <span className={pill}>
          <Switch label="Analysis Mode" on={prefs.analysis} onChange={(on) => update({ analysis: on })} />
        </span>
      ) : null}
    </>
  );

  return (
    <div ref={top} className="flex scroll-mt-4 flex-col gap-6">
      {/* The lesson's parts and its voice-over stay at the top of the screen while the learner scrolls. */}
      <div
        className={`sticky top-0 z-30 -mx-4 flex flex-col gap-3 bg-paper/80 px-4 py-3 font-sans backdrop-blur-md ${
          // The Questions tab is wider than the text: the bar's frosted background widens with it, so the questions
          // scrolling under it don't show beside it.
          tab === "questions"
            ? "lg:bg-transparent lg:backdrop-blur-none lg:before:absolute lg:before:inset-y-0 lg:before:left-1/2 lg:before:-z-10 lg:before:w-[min(82rem,_100vw_-_1rem)] lg:before:-translate-x-1/2 lg:before:bg-paper/80 lg:before:backdrop-blur-md lg:before:content-['']"
            : ""
        }`}
      >
        {/*
          The lesson's parts as light coloured buttons, one colour each; the open one fuller, outlined and lifted. On a
          phone every tab gets an equal column (icon above a short name), so all of them always fit.
        */}
        <div className="flex items-center gap-2 sm:gap-3">
          <div
            role="tablist"
            aria-label="Lesson parts"
            onKeyDown={onTabKey}
            style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
            className="grid min-w-0 flex-1 gap-1.5 py-1 sm:flex sm:flex-wrap sm:gap-2.5"
          >
            {tabs.map((t) => (
              <button
                key={t.id}
                id={`tab-${t.id}`}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                aria-controls={`panel-${t.id}`}
                tabIndex={tab === t.id ? 0 : -1}
                onClick={() => choose(t.id)}
                className={`group relative flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl border-2 px-0.5 py-1.5 text-[0.68rem] font-bold tracking-tight transition hover:-translate-y-0.5 hover:shadow-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent aria-selected:-translate-y-0.5 aria-selected:text-paper aria-selected:shadow-soft sm:flex-row sm:gap-2 sm:rounded-full sm:px-4 sm:py-2 sm:text-sm sm:tracking-normal ${TAB_TINT[t.id]}`}
              >
                <span aria-hidden="true" className="text-lg leading-none sm:text-base">
                  {t.icon}
                </span>
                <span className="max-w-full truncate">
                  {t.short ? (
                    <>
                      <span className="sm:hidden">{t.short}</span>
                      <span className="hidden sm:inline">{t.label}</span>
                    </>
                  ) : (
                    t.label
                  )}
                </span>
                {t.count !== undefined ? (
                  <span className="absolute top-1 right-1.5 min-w-4 rounded-full bg-surface px-1 text-[0.65rem] leading-4 font-extrabold text-ink sm:static sm:px-1.5 sm:text-xs">
                    {t.count}
                  </span>
                ) : null}
              </button>
            ))}
          </div>

          {/* Reading settings float over the page from here, on every screen, so the text keeps the whole width. */}
          <button
            ref={settingsButton}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={settingsOpen}
            aria-controls="reading-settings-dialog"
            aria-label="Reading settings"
            title="Reading settings"
            onClick={() => setSettingsOpen((o) => !o)}
            className="grid size-12 shrink-0 place-items-center rounded-full border border-line/70 bg-surface text-xl shadow-soft hover:border-accent aria-expanded:border-accent aria-expanded:bg-accent-soft"
          >
            <span aria-hidden="true">⚙️</span>
          </button>
        </div>
        <ReadingSettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} anchor={settingsButton} />
        {/* The article's voice-over: shown on the Article tab only, kept loaded (and where it stopped) elsewhere. */}
        {tracks.length ? (
          <div hidden={tab !== "article"}>
            <AudioPlayer ref={player} tracks={tracks} text={text} />
          </div>
        ) : null}
        {/*
          Right under the listening bar, in the sticky bar so it stays in view: how to use the article on the left, its
          Translation and Analysis Mode switches on the right (they wrap under the hint on a narrow phone).
        */}
        {tab === "article" ? (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <p className="min-w-0 flex-1 basis-56 text-sm text-muted">
              {(shadowing
                ? [
                    canHearSentences
                      ? "Shadowing: tap a sentence to hear it, then say it aloud."
                      : "Shadowing: this lesson’s voice can’t play single sentences yet.",
                  ]
                : [
                    dictionaryOn ? "Tap a word for its meaning." : "",
                    chunkCardsOn && CHUNK_CARD_HOVER ? "Point at (or tap) a phrase for its meaning." : "",
                    canHearSentences ? `Tap ${dictionaryOn ? "anywhere else in" : "any"} sentence to hear it.` : "",
                  ]
              )
                .filter(Boolean)
                .join(" ")}
              {/* Without hovering, chunk cards open by a tap only: said on touch screens, where it works. */}
              {!shadowing && chunkCardsOn && !CHUNK_CARD_HOVER ? (
                <span className="pointer-fine:hidden"> Tap a phrase for its meaning.</span>
              ) : null}
            </p>
            <div role="group" aria-label="Article view" className="ml-auto flex flex-wrap justify-end gap-2">
              {articleSwitches}
              {/* The article as the learner sees it now (with its translation, Analysis Mode, or both), as a file. */}
              <ArticleDownload
                downloads={downloads}
                translation={translateOn && hasTranslations ? prefs.language : null}
                analysis={analysisOn}
                color={prefs.translationColor}
              />
            </div>
          </div>
        ) : null}
      </div>

      <div
        id="panel-article"
        role="tabpanel"
        aria-labelledby="tab-article"
        hidden={tab !== "article"}
        className="flex flex-col gap-6"
      >
        <TranslationNote available={hasTranslations} preview={previewTranslations} chunks={hasChunks} />

        {analysisOn ? (
          // Folded by default: its title already shows the five parts' colours; open it for what each one means.
          <details className="group rounded-2xl border border-line bg-surface px-4 py-3 font-sans text-sm">
            <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1.5 font-semibold [&::-webkit-details-marker]:hidden">
              <span className="flex items-center gap-2">
                <span aria-hidden="true" className="text-muted transition-transform group-open:rotate-90">
                  ▸
                </span>
                Analysis Mode: what the colours mean
              </span>
              <span className="flex gap-1" aria-label="Subject, Verb, Object, Complement, Adverbial">
                {ROLE_ORDER.map((r) => (
                  <span
                    key={r}
                    aria-hidden="true"
                    title={ROLES[r].name}
                    className={`rounded-md px-1.5 text-xs font-bold ${ROLES[r].mark} ${ROLES[r].letter}`}
                  >
                    [{r}]
                  </span>
                ))}
              </span>
            </summary>
            <AnalysisLegend className="mt-2" />
            {analysis.length < sentenceCount ? (
              <p className="mt-2 text-muted">
                {analysis.length} of {sentenceCount} sentences are analysed so far.
              </p>
            ) : null}
          </details>
        ) : null}

        <div
          ref={text}
          onClick={onTextClick}
          onPointerMove={onTextPointerMove}
          onPointerDown={(e) => {
            pointerKind.current = e.pointerType;
          }}
          onPointerLeave={() => {
            showHover(null);
            linkKey.current = null;
            litChunk.current = null;
            showLink(null, null);
            window.clearTimeout(chunkTimers.current.open);
            if (openChunk && !openChunk.pinned) closeChunkSoon();
            else if (openChunk) lightChunk(openChunk);
            markWord(null, null);
            window.clearTimeout(timers.current.open);
            if (openWord && !openWord.pinned) closeHoverSoon();
          }}
          style={
            prefs.translationColor
              ? ({ "--translation-ink": prefs.translationColor } as React.CSSProperties)
              : undefined
          }
          className={`lesson-text font-reading text-[1.1875rem] leading-[1.75] text-ink ${canHearSentences || dictionaryOn || chunkCardsOn ? "cursor-pointer" : ""}`}
        >
          <RichTextRenderer doc={body} speakers={speakers} extras={extras} />
        </div>
        {openChunk && chunkCardsOn ? (
          <ChunkCard
            key={chunkId(openChunk)}
            open={openChunk}
            language={prefs.language}
            onClose={closeChunk}
            onPlaySentence={canHearSentences ? playChunkSentence : undefined}
            onPointerEnter={() => window.clearTimeout(chunkTimers.current.close)}
            onPointerLeave={() => {
              if (!openChunk.pinned) closeChunkSoon();
            }}
          />
        ) : null}
        {openWord && dictionaryOn ? (
          <QuickDictionaryCard
            key={`${openWord.word.blockId}:${openWord.word.start}`}
            open={openWord}
            language={prefs.language}
            onClose={closeCard}
            sentenceTranslation={sentenceTranslationOf(openWord)}
            analysisPart={analysisOn ? partAt(analysis, openWord.word.blockId, openWord.word.start) : null}
            onPlaySentence={canHearSentences && openWord.sentence ? playOpenSentence : undefined}
            onPointerEnter={() => window.clearTimeout(timers.current.close)}
            onPointerLeave={() => {
              if (!openWord.pinned) closeHoverSoon();
            }}
          />
        ) : null}
        {openItem && lexicalOn && tab === "article"
          ? (() => {
              const item = lexicalItems.find((i) => i.id === openItem.id);
              return item ? (
                <LexicalItemPopover
                  key={item.id}
                  item={item}
                  language={prefs.language}
                  rect={openItem.rect}
                  onClose={closeItem}
                  onSeeMore={seeMoreDetail}
                />
              ) : null;
            })()
          : null}
        {notice ? (
          <p role="status" className="rounded-lg bg-surface px-4 py-2 font-sans text-sm text-muted shadow-sm">
            {notice}
          </p>
        ) : null}
      </div>

      {/*
        The test, IELTS-style: the passage beside the questions. On a computer the tab takes the page's width, the
        passage on the left (it stays in view, and scrolls on its own when long) and the questions on the right. Phones
        and tablets show the passage above the questions, in a box of its own.
      */}
      <div
        id="panel-questions"
        role="tabpanel"
        aria-labelledby="tab-questions"
        hidden={tab !== "questions"}
        ref={questionsPanel}
        // Columns: the passage, the divider, the questions (the grid applies on computers only).
        style={{ gridTemplateColumns: `minmax(0, ${split}fr) 2rem minmax(0, ${100 - split}fr)` }}
        className="flex flex-col gap-6 lg:ml-[calc(50%_-_min(40rem,_50vw_-_1.5rem))] lg:grid lg:w-[min(80rem,_100vw_-_3rem)] lg:items-start lg:gap-0"
      >
        {/* Only while the tab is open, so the lesson text is never on the page twice. */}
        {tab === "questions" ? (
          <section
            id="passage-pane"
            aria-labelledby="passage-heading"
            className="max-h-[40vh] overflow-y-auto rounded-3xl border border-line/70 bg-surface p-5 shadow-soft lg:sticky lg:top-24 lg:max-h-[calc(100dvh_-_7rem)] lg:p-6"
          >
            <h2
              id="passage-heading"
              className="mb-3 font-sans text-xs font-semibold tracking-wider text-muted uppercase"
            >
              Reading passage
            </h2>
            <div className="lesson-text font-reading text-[1.0625rem] leading-[1.75] text-ink">
              <RichTextRenderer doc={body} speakers={speakers} />
            </div>
          </section>
        ) : null}
        {/*
          The divider between the passage and the questions (computers): drag it to give either more room; arrow keys
          move it too, Home/End to the limits, and a double-click (or Enter) goes back to 40/60. The width is
          remembered.
        */}
        {tab === "questions" ? (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize the passage and the questions"
            aria-controls="passage-pane"
            aria-valuenow={split}
            aria-valuemin={SPLIT_MIN}
            aria-valuemax={SPLIT_MAX}
            aria-valuetext={`Passage ${split}%, questions ${100 - split}%`}
            tabIndex={0}
            title="Drag to resize · double-click to reset"
            onPointerDown={startResize}
            onPointerMove={moveResize}
            onPointerUp={endResize}
            onPointerCancel={endResize}
            onDoubleClick={() => setSplitFor(40, true)}
            onKeyDown={onSplitKey}
            className="group hidden cursor-col-resize touch-none self-stretch justify-center outline-none lg:flex"
          >
            <span className="sticky top-24 flex h-[calc(100dvh_-_7rem)] items-center">
              <span className="relative flex h-full w-px items-center justify-center bg-line transition-colors group-hover:bg-accent group-focus-visible:bg-accent group-data-dragging:bg-accent">
                <span
                  aria-hidden="true"
                  className="absolute flex h-12 w-2.5 flex-col items-center justify-center gap-1 rounded-full border border-line bg-surface shadow-soft group-hover:border-accent group-focus-visible:border-accent group-focus-visible:ring-2 group-focus-visible:ring-accent"
                >
                  <span className="size-0.5 rounded-full bg-muted" />
                  <span className="size-0.5 rounded-full bg-muted" />
                  <span className="size-0.5 rounded-full bg-muted" />
                </span>
              </span>
            </span>
          </div>
        ) : null}
        <div className="flex min-w-0 flex-col gap-6 font-sans">
          {questionCount ? questions : <p className="text-muted">There are no questions for this lesson yet.</p>}
        </div>
      </div>

      <div
        id="panel-vocabulary"
        role="tabpanel"
        aria-labelledby="tab-vocabulary"
        hidden={tab !== "vocabulary"}
        className="font-sans"
      >
        <LexicalPanel items={lexicalItems} language={prefs.language} focus={lexicalFocus} />
      </div>

      <div
        id="panel-downloads"
        role="tabpanel"
        aria-labelledby="tab-downloads"
        hidden={tab !== "downloads"}
        className="font-sans"
      >
        <DownloadPanel downloads={downloads} language={prefs.language} />
      </div>
    </div>
  );
}
