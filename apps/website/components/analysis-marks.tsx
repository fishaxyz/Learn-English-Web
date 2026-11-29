"use client";

import type { ReadingLessonQuery } from "@english/graphql";
import { clauseLabel, ROLES, type Role } from "@english/ui";
import { useEffect, type ReactNode, type RefObject } from "react";
import { rangeForSpan, sentencesOf } from "../lib/text-spans";

type Lesson = Extract<NonNullable<ReadingLessonQuery["resourceBySlug"]>, { analysis: unknown }>;
/** A sentence's approved analysis (ADR 0019): its parts and clauses, code points into its block. */
export type SentenceAnalysis = Lesson["analysis"][number];

const ROLE_LIST: Role[] = ["S", "V", "O", "C", "A"];
const highlightName = (role: Role) => `analysis-${role.toLowerCase()}`;
type Registry = { set: (name: string, h: unknown) => void; delete: (name: string) => void };
const registry = (): Registry | null =>
  typeof CSS !== "undefined" && "highlights" in CSS ? (CSS as unknown as { highlights: Registry }).highlights : null;

/**
 * What Analysis Mode adds inside a block: each part's letter before its first word, and each clause's bracket with
 * its label ("Relative clause [ … ]"). All marked data-extra (outside the lesson text, so offsets still line up) and
 * hidden from screen readers, which get the parts from the legend instead.
 */
export function analysisInserts(sentences: SentenceAnalysis[]) {
  const out = new Map<number, ReactNode[]>();
  const add = (at: number, node: ReactNode) => out.set(at, [...(out.get(at) ?? []), node]);
  for (const s of sentences) {
    for (const c of s.clauses) {
      add(
        c.end,
        <span key={`close-${c.start}-${c.end}`} data-extra="" aria-hidden="true" className="font-sans text-muted">
          ]
        </span>
      );
    }
    for (const c of s.clauses) {
      add(
        c.start,
        <span key={`open-${c.start}-${c.end}`} data-extra="" aria-hidden="true" className="font-sans text-muted">
          <sup className="mr-0.5 text-[0.6em] font-semibold tracking-wide uppercase">{clauseLabel(c)}</sup>[
        </span>
      );
    }
    for (const p of s.parts) {
      add(
        p.start,
        <sup
          key={`part-${p.start}`}
          data-extra=""
          aria-hidden="true"
          className={`mr-0.5 font-sans text-[0.6em] font-bold ${ROLES[p.role].letter}`}
        >
          {p.role}
        </sup>
      );
    }
  }
  return out;
}

/** Colours each part of the analysed sentences in the lesson text (the browser's highlight API: no re-render). */
export function useAnalysisHighlights(
  text: RefObject<HTMLElement | null>,
  sentences: SentenceAnalysis[],
  on: boolean,
  /** Anything that re-renders the text (translations shown, a sentence tapped). */
  redraw: unknown
) {
  useEffect(() => {
    const highlights = registry();
    const Highlight = (window as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
    const clear = () => ROLE_LIST.forEach((r) => highlights?.delete(highlightName(r)));
    const container = text.current;
    if (!on || !highlights || !Highlight || !container) {
      clear();
      return;
    }
    for (const role of ROLE_LIST) {
      const ranges = sentences.flatMap((s) =>
        s.parts
          .filter((p) => p.role === role)
          .map((p) => rangeForSpan(container, s.blockId, p.start, p.end))
          .filter((r): r is Range => r !== null)
      );
      if (ranges.length) highlights.set(highlightName(role), new Highlight(...ranges));
      else highlights.delete(highlightName(role));
    }
    return clear;
  }, [text, sentences, on, redraw]);
}

/** The part a place in the text belongs to (for the word card), and the clause it's in, if any. */
export function partAt(sentences: SentenceAnalysis[], blockId: string, offset: number) {
  const sentence = sentences.find((s) => s.blockId === blockId && s.start <= offset && offset < s.end);
  if (!sentence) return null;
  const part = sentence.parts.find((p) => p.start <= offset && offset < p.end);
  const clause = [...sentence.clauses].reverse().find((c) => c.start <= offset && offset < c.end) ?? null;
  return part || clause ? { role: part?.role ?? null, clause } : null;
}

type DocNode = { type?: string; text?: string; attrs?: Record<string, unknown>; content?: DocNode[] };

/** How many sentences the lesson has (headings and paragraphs), to say how much of it is analysed. */
export function countSentences(body: unknown) {
  let n = 0;
  const walk = (node: DocNode) => {
    if ((node.type === "paragraph" || node.type === "heading") && node.attrs?.["id"]) {
      const text = (node.content ?? []).map((c) => (c.type === "text" ? (c.text ?? "") : "")).join("");
      n += sentencesOf(text).filter((s) => /\p{L}/u.test([...text].slice(s.start, s.end).join(""))).length;
      return;
    }
    (node.content ?? []).forEach(walk);
  };
  walk(body as DocNode);
  return n;
}
