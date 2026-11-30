"use client";

import { blockById, blockText, pointInText, rangeForSpan, sentenceAt } from "../lib/text-spans";

/**
 * Chunk links (ADR 0022): hovering an Analysis Mode chunk of a sentence lights up the piece of its translation that
 * means it, and the other way round. Both are coloured with the browser's highlight API, so nothing re-renders.
 */
export type TranslationLink = {
  sourceStart: number;
  sourceEnd: number;
  targetStart: number;
  targetEnd: number;
  /** The chunk's part: both pieces light up in its Analysis Mode colour. */
  role?: "S" | "V" | "O" | "C" | "A" | null;
};
/** Each language's links, by sentence (`blockId:start`). */
export type TranslationLinks = Record<string, Record<string, TranslationLink[]>>;
/** A link under the pointer: its sentence (block and start) and the link itself. */
export type FoundLink = { blockId: string; start: number; link: TranslationLink };

/** One highlight per colour: a link lights up in its chunk's part's colour (or the plain one without a part). */
const NAMES = ["translation-link", ...["s", "v", "o", "c", "a"].map((r) => `translation-link-${r}`)];
const nameOf = (link: TranslationLink) =>
  link.role ? `translation-link-${link.role.toLowerCase()}` : "translation-link";
type Registry = { set: (name: string, h: unknown) => void; delete: (name: string) => void };
const registry = (): Registry | null =>
  typeof CSS !== "undefined" && "highlights" in CSS ? (CSS as unknown as { highlights: Registry }).highlights : null;

/** The text position under (x, y), wherever it is (the browser's caret helpers). */
function caretAt(x: number, y: number): { node: Node; offset: number } | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  };
  const pos = doc.caretPositionFromPoint?.(x, y);
  if (pos) return { node: pos.offsetNode, offset: pos.offset };
  const range = document.caretRangeFromPoint?.(x, y);
  return range ? { node: range.startContainer, offset: range.startOffset } : null;
}

/** The UTF-16 index of a code-point offset into `text`. */
const unitIndex = (text: string, codePoints: number) => [...text].slice(0, codePoints).join("").length;

/**
 * The link under the pointer, when that sentence's translation is showing: from a word of the lesson text, or from
 * a word of a translation (marked `data-translation="blockId:start"`).
 */
export function linkAt(
  container: HTMLElement,
  x: number,
  y: number,
  target: EventTarget | null,
  linksOf: (key: string) => TranslationLink[] | undefined
): FoundLink | null {
  const translation = (target as HTMLElement | null)?.closest?.("[data-translation]") as HTMLElement | null;
  if (translation) {
    const key = translation.dataset["translation"] ?? "";
    const caret = caretAt(x, y);
    const node = translation.firstChild;
    if (!caret || !node || caret.node !== node || node.nodeType !== Node.TEXT_NODE) return null;
    const offset = [...(node.textContent ?? "").slice(0, caret.offset)].length;
    const link = linksOf(key)?.find((l) => l.targetStart <= offset && offset < l.targetEnd);
    const [blockId = "", start = "0"] = [key.slice(0, key.lastIndexOf(":")), key.slice(key.lastIndexOf(":") + 1)];
    return link ? { blockId, start: Number(start), link } : null;
  }
  const at = pointInText(container, x, y);
  const block = at ? blockById(container, at.blockId) : null;
  const sentence = at && block ? sentenceAt(blockText(block), at.offset) : null;
  if (!at || !sentence) return null;
  const inSentence = at.offset - sentence.start;
  const link = linksOf(`${at.blockId}:${sentence.start}`)?.find(
    (l) => l.sourceStart <= inSentence && inSentence < l.sourceEnd
  );
  return link ? { blockId: at.blockId, start: sentence.start, link } : null;
}

/** Lights up a link's two pieces (or clears them). */
export function showLink(container: HTMLElement | null, found: FoundLink | null) {
  const highlights = registry();
  const Highlight = (window as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
  if (!highlights || !Highlight) return;
  for (const name of NAMES) highlights.delete(name);
  if (!found || !container) return;
  const { blockId, start, link } = found;
  const ranges: Range[] = [];
  const source = rangeForSpan(container, blockId, start + link.sourceStart, start + link.sourceEnd);
  if (source) ranges.push(source);
  const el = container.querySelector(`[data-translation="${CSS.escape(`${blockId}:${start}`)}"]`);
  const node = el?.firstChild;
  if (node && node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent ?? "";
    const range = document.createRange();
    range.setStart(node, unitIndex(text, link.targetStart));
    range.setEnd(node, unitIndex(text, link.targetEnd));
    ranges.push(range);
  }
  if (!ranges.length) return;
  const highlight = new Highlight(...ranges) as { priority?: number };
  // Above the sentence-under-the-pointer tint, so the English shows exactly the same colour as its translation.
  highlight.priority = 1;
  highlights.set(nameOf(link), highlight);
}
