import type { ReactNode } from "react";
import { sentencesOf } from "../lib/text-spans";

/** A chunk of a sentence (code points from the sentence's start), its part, and its translation (ADR 0021). */
export type Chunk = { start: number; end: number; role: "S" | "V" | "O" | "C" | "A"; text: string };
/** Each language's chunk translations, by sentence (`blockId:start`). */
export type ChunkTranslations = Record<string, Record<string, Chunk[]>>;

/** Each part's colours (Analysis Mode's), written out whole so Tailwind finds them. */
const TINT: Record<Chunk["role"], { line: string; hover: string; ink: string }> = {
  S: { line: "border-role-s-ink/40", hover: "group-hover/chunk:bg-role-s", ink: "text-role-s-ink" },
  V: { line: "border-role-v-ink/40", hover: "group-hover/chunk:bg-role-v", ink: "text-role-v-ink" },
  O: { line: "border-role-o-ink/40", hover: "group-hover/chunk:bg-role-o", ink: "text-role-o-ink" },
  C: { line: "border-role-c-ink/40", hover: "group-hover/chunk:bg-role-c", ink: "text-role-c-ink" },
  A: { line: "border-role-a-ink/40", hover: "group-hover/chunk:bg-role-a", ink: "text-role-a-ink" },
};

/**
 * A paragraph laid out chunk by chunk (the "Chunk by chunk" display, ADR 0021): every chunk of a translated sentence
 * is a little column, the English on top and its translation beneath; hovering (or tapping) a chunk colours both.
 * The English is the lesson text, character for character, so read-along and sentence taps still line up; the
 * translations are marked data-extra. Sentences without chunk translations keep their sentence translation (if any).
 */
export function chunkedChildren(
  text: string,
  chunksAt: (start: number) => Chunk[] | undefined,
  sentenceTranslation: (span: { start: number; end: number }) => string | null,
  lang: string
): ReactNode[] {
  const chars = [...text];
  const piece = (a: number, b: number) => chars.slice(a, b).join("");
  const out: ReactNode[] = [];
  let at = 0;
  for (const span of sentencesOf(text)) {
    if (span.start > at) out.push(piece(at, span.start));
    const chunks = chunksAt(span.start);
    if (chunks?.length) {
      let inside = span.start;
      for (const c of chunks) {
        const start = span.start + c.start;
        const end = span.start + c.end;
        if (start < inside || end > span.end) continue; // never trust a chunk outside its sentence
        if (start > inside) out.push(piece(inside, start));
        const tint = TINT[c.role];
        out.push(
          <span
            key={`chunk-${start}`}
            className="group/chunk mx-px inline-flex max-w-full cursor-pointer flex-col align-top"
          >
            <span className={`rounded-t-md border-b-2 px-0.5 transition-colors ${tint.line} ${tint.hover}`}>
              {piece(start, end)}
            </span>
            <span
              data-extra=""
              lang={lang}
              className={`rounded-b-md px-0.5 pb-1 font-sans text-[0.72em] leading-snug font-semibold transition-colors ${tint.ink} ${tint.hover}`}
            >
              {/* A chunk the aligner found no piece for (ADR 0037) keeps its line. */}
              {c.text || "\u00a0"}
            </span>
          </span>
        );
        inside = end;
      }
      if (span.end > inside) out.push(piece(inside, span.end));
    } else {
      out.push(piece(span.start, span.end));
      const t = sentenceTranslation(span);
      if (t) {
        out.push(
          <span
            key={`sentence-${span.start}`}
            data-extra=""
            lang={lang}
            className="my-2 block border-l-2 border-accent/40 pl-3 font-sans text-base leading-relaxed text-[var(--translation-ink,var(--color-tag-blue))]"
          >
            {t}
          </span>
        );
      }
    }
    at = span.end;
  }
  if (at < chars.length) out.push(piece(at, chars.length));
  return out;
}
