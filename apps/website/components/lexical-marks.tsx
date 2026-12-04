"use client";

import type { LexicalItemKind } from "@english/graphql";
import { codePointOffset, findLexicalSpans } from "@english/graphql/lexical-match";
import { useEffect, type RefObject } from "react";
import { rangeForSpan } from "../lib/text-spans";

/** Where one of the lesson's lexical items is in the article: code points into its block (ADR 0031). */
export type LexicalSpot = { id: string; kind: LexicalItemKind; blockId: string; start: number; end: number };

const KINDS: LexicalItemKind[] = ["KEYWORD", "COLLOCATION", "IDIOM", "PHRASAL_VERB", "STRUCTURE", "PARAPHRASE"];
const highlightName = (kind: LexicalItemKind) => `lexical-${kind.toLowerCase().replace("_", "-")}`;
type Registry = { set: (name: string, h: unknown) => void; delete: (name: string) => void };
const registry = (): Registry | null =>
  typeof CSS !== "undefined" && "highlights" in CSS ? (CSS as unknown as { highlights: Registry }).highlights : null;

type DocNode = { type?: string; text?: string; attrs?: Record<string, unknown>; content?: DocNode[] };

/** Each block's text as the page shows it (text only, as the API counts it). */
function blocksOf(body: unknown) {
  const out: { blockId: string; text: string }[] = [];
  const walk = (node: DocNode) => {
    if ((node.type === "paragraph" || node.type === "heading") && typeof node.attrs?.["id"] === "string") {
      out.push({
        blockId: node.attrs["id"],
        text: (node.content ?? []).map((c) => (c.type === "text" ? (c.text ?? "") : "")).join(""),
      });
      return;
    }
    (node.content ?? []).forEach(walk);
  };
  walk(body as DocNode);
  return out;
}

/** The items' places in the article: each item once, where it first appears. */
export function lexicalSpots(body: unknown, items: { id: string; text: string; kind: LexicalItemKind }[]) {
  const blocks = blocksOf(body);
  const kinds = new Map(items.map((i) => [i.id, i.kind]));
  // A paraphrase is a long stretch of the text: other items inside it still show.
  const found = findLexicalSpans(
    blocks,
    items.map((i) => ({ id: i.id, text: i.text, overlaps: i.kind === "PARAPHRASE" }))
  );
  return blocks.flatMap(({ blockId, text }) =>
    (found.get(blockId) ?? []).map((s): LexicalSpot => ({
      id: s.id,
      kind: kinds.get(s.id) ?? "KEYWORD",
      blockId,
      start: codePointOffset(text, s.start),
      end: codePointOffset(text, s.end),
    }))
  );
}

/** The item at a place in the text, if any: the shortest, when a paraphrase covers another item. */
export const spotAt = (spots: LexicalSpot[], blockId: string, offset: number) =>
  spots
    .filter((s) => s.blockId === blockId && s.start <= offset && offset < s.end)
    .sort((a, b) => a.end - a.start - (b.end - b.start))[0] ?? null;

/** Colours each item in its kind's colour (the browser's highlight API: no re-render), as the Vocabulary tab does. */
export function useLexicalHighlights(
  text: RefObject<HTMLElement | null>,
  spots: LexicalSpot[],
  on: boolean,
  /** Anything that re-renders the text (translations shown, a sentence tapped). */
  redraw: unknown
) {
  useEffect(() => {
    const highlights = registry();
    const Highlight = (window as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
    const clear = () => KINDS.forEach((k) => highlights?.delete(highlightName(k)));
    const container = text.current;
    if (!on || !highlights || !Highlight || !container) {
      clear();
      return;
    }
    for (const kind of KINDS) {
      const ranges = spots
        .filter((s) => s.kind === kind)
        .map((s) => rangeForSpan(container, s.blockId, s.start, s.end))
        .filter((r): r is Range => r !== null);
      if (ranges.length) highlights.set(highlightName(kind), new Highlight(...ranges));
      else highlights.delete(highlightName(kind));
    }
    return clear;
  }, [text, spots, on, redraw]);
}
