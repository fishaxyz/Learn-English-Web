import type { ExerciseSetInput } from "../assessment/schemas";
import type { DownloadLesson, DownloadParagraph, DownloadTranslation } from "./lesson";

/**
 * A lesson's downloadable files (ADR 0013), described once and drawn by both the Word and the PDF writers:
 * the Reading test (the passage and its questions, laid out like an IELTS paper, no answers), the answer key (the
 * answers with the editor's explanations), the vocabulary (the editor's sheet, in the learner's language), and the
 * Analysis Mode passage (ADR 0019: each sentence part coloured and lettered as on the page, clauses in brackets).
 */
export type Run = {
  text: string;
  bold?: boolean;
  italic?: boolean;
  muted?: boolean;
  /** A background colour behind the text (hex, no #): an Analysis Mode part. */
  shade?: string;
  /** The text's own colour (hex, no #). */
  color?: string;
  /** Small and raised: a part's letter, a clause's label. */
  sup?: boolean;
};
export type Block =
  | { type: "title"; text: string }
  | { type: "subtitle"; text: string }
  | { type: "heading"; text: string }
  | { type: "subheading"; text: string }
  /** `label` hangs to the left of the text (a paragraph letter, a question number); `indent` is 0, 1 or 2. */
  | { type: "paragraph"; runs: Run[]; label?: string; indent?: number }
  /** Lines in a frame: a list of headings, a word box. */
  | { type: "box"; lines: { label?: string; runs: Run[] }[] }
  /**
   * A passage paragraph with coloured runs (Analysis Mode), laid out word by word in the PDF. Like a paragraph, it
   * may hang a `label`; an empty label lines it up with labelled ones.
   */
  | { type: "marked"; runs: Run[]; label?: string }
  | { type: "pageBreak" };
export type LessonDocument = { title: string; blocks: Block[] };

type Question = ExerciseSetInput["questions"][number];
const letter = (i: number) => String.fromCharCode(65 + i);
const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii", "xiii", "xiv", "xv"];
const text = (t: string, more: Omit<Run, "text"> = {}): Run => ({ text: t, ...more });
/** A passage paragraph's letter, at the start of its text as the owner's script files write it: "[A] …". */
const paragraphMark = (i: number): Run => text(`[${letter(i)}] `, { bold: true });

/** How many numbers a question takes on the paper: one per item, gap or letter to choose. */
function marks(q: Question) {
  switch (q.type) {
    case "MATCHING":
      return q.prompt.items.length;
    case "COMPLETION":
    case "GAP_FILL":
      return q.prompt.segments.filter((s) => "gapId" in s).length;
    case "MULTIPLE_CHOICE":
      return q.prompt.choose;
    default:
      return 1;
  }
}

/** The paper's numbering: each set's first and last number. */
function numbered(sets: ExerciseSetInput[]) {
  let next = 1;
  return sets.map((set) => {
    const from = next;
    const starts = set.questions.map((q) => {
      const n = next;
      next += marks(q);
      return n;
    });
    return { set, from, to: next - 1, starts };
  });
}

const range = (from: number, to: number) => (from === to ? `Question ${from}` : `Questions ${from}–${to}`);

/** A set's own title, when it isn't just "Questions 1–4" (e.g. a summary's heading after the colon). */
function ownTitle(title: string) {
  const m = /^Questions?\s+\d+(?:\s*[–—-]\s*\d+)?\s*:?\s*(.*)$/i.exec(title);
  return (m ? m[1] : title)?.trim() || null;
}

/** Instructions one sentence per line, as IELTS papers print them. */
const sentences = (s: string) =>
  s
    .split(/\n+|(?<=[.?!])\s+(?=(?:[A-Z]|NB\b))/)
    .map((l) => l.trim())
    .filter(Boolean);

const LEGEND: Record<string, [string, string][]> = {
  TRUE_FALSE_NOT_GIVEN: [
    ["TRUE", "if the statement agrees with the information"],
    ["FALSE", "if the statement contradicts the information"],
    ["NOT GIVEN", "if there is no information on this"],
  ],
  YES_NO_NOT_GIVEN: [
    ["YES", "if the statement agrees with the claims of the writer"],
    ["NO", "if the statement contradicts the claims of the writer"],
    ["NOT GIVEN", "if it is impossible to say what the writer thinks about this"],
  ],
};

const OPTION_LIST: Record<string, string> = {
  HEADINGS: "List of Headings",
  FEATURES: "List of options",
  SENTENCE_ENDINGS: "List of endings",
};

/** Matching options are worth listing unless they're only their own letters (paragraphs A–G). */
const optionMark = (q: Extract<Question, { type: "MATCHING" }>, i: number) =>
  q.prompt.variant === "HEADINGS" ? (ROMAN[i] ?? String(i + 1)) : letter(i);

function questionBlocks(q: Question, start: number): Block[] {
  switch (q.type) {
    case "TRUE_FALSE_NOT_GIVEN":
    case "YES_NO_NOT_GIVEN":
      return [{ type: "paragraph", label: String(start), runs: [text(q.prompt.statement)] }];
    case "SHORT_ANSWER":
      return [{ type: "paragraph", label: String(start), runs: [text(q.prompt.question)] }];
    case "SINGLE_CHOICE":
    case "MULTIPLE_CHOICE": {
      const label = q.type === "MULTIPLE_CHOICE" ? `${start}–${start + q.prompt.choose - 1}` : String(start);
      const choose = q.type === "MULTIPLE_CHOICE" ? ` Choose ${q.prompt.choose} letters.` : "";
      return [
        { type: "paragraph", label, runs: [text(q.prompt.stem), text(choose, { italic: true })] },
        ...q.options.map((o, i): Block => ({ type: "paragraph", indent: 1, label: letter(i), runs: [text(o)] })),
      ];
    }
    case "MATCHING": {
      const listed = q.options.some((o, i) => o.trim() !== optionMark(q, i));
      return [
        ...(listed
          ? ([
              { type: "subheading", text: OPTION_LIST[q.prompt.variant] ?? "Options" },
              {
                type: "box",
                lines: q.options.map((o, i) => ({ label: optionMark(q, i), runs: [text(o)] })),
              },
            ] satisfies Block[])
          : []),
        ...q.prompt.items.map((item, i): Block => ({
          type: "paragraph",
          label: String(start + i),
          runs: [text(item.text)],
        })),
      ];
    }
    case "COMPLETION":
    case "GAP_FILL": {
      // Gaps as "(10) …………"; a sentence completion's lines stay separate paragraphs.
      let n = start;
      const lines: Run[][] = [[]];
      for (const s of q.prompt.segments) {
        if ("gapId" in s) {
          lines.at(-1)?.push(text(`(${n++}) `, { bold: true }), text("…………………"));
          continue;
        }
        const [first = "", ...rest] = s.text.split("\n");
        lines.at(-1)?.push(text(first));
        for (const r of rest) lines.push([text(r)]);
      }
      const box =
        q.type === "COMPLETION" && q.prompt.wordBox
          ? ([
              {
                type: "box",
                lines: q.prompt.wordBox.map((w, i) => ({ label: letter(i), runs: [text(w)] })),
              },
            ] satisfies Block[])
          : [];
      return [
        ...lines.filter((l) => l.some((r) => r.text.trim())).map((runs): Block => ({ type: "paragraph", runs })),
        ...box,
      ];
    }
  }
}

/** The Reading test: the passage (paragraphs lettered "[A] …", "[B] …") then every set of questions. */
export function readingTest(lesson: DownloadLesson): LessonDocument {
  const sets = numbered(lesson.sets);
  const last = sets.at(-1)?.to ?? 0;
  const lettered = lesson.paragraphs.length > 1;
  const blocks: Block[] = [{ type: "title", text: lesson.title }];
  if (lesson.summary) blocks.push({ type: "subtitle", text: lesson.summary });
  if (last) {
    blocks.push({
      type: "paragraph",
      runs: [
        text("You should spend about 20 minutes on "),
        text(range(1, last), { bold: true }),
        text(", which are based on the Reading Passage below."),
      ],
    });
  }
  blocks.push(
    ...lesson.paragraphs.map((p, i): Block => ({
      type: "paragraph",
      runs: lettered ? [paragraphMark(i), text(p)] : [text(p)],
    }))
  );
  for (const [i, { set, from, to, starts }] of sets.entries()) {
    // The questions start on a new page after the passage, then follow on, as in a real paper.
    if (i === 0) blocks.push({ type: "pageBreak" });
    blocks.push({ type: "heading", text: range(from, to) });
    const types = new Set(set.questions.map((q) => q.type));
    const instructions = set.instructions ?? "";
    blocks.push(...sentences(instructions).map((s): Block => ({ type: "paragraph", runs: [text(s)] })));
    for (const type of types) {
      const legend = LEGEND[type];
      if (legend && !/if the statement/i.test(instructions)) {
        blocks.push(
          ...legend.map(([word, meaning]): Block => ({
            type: "paragraph",
            indent: 1,
            runs: [text(word, { bold: true }), text(`  ${meaning}`)],
          }))
        );
      }
    }
    const own = ownTitle(set.title);
    if (own) blocks.push({ type: "subheading", text: own });
    set.questions.forEach((q, i) => blocks.push(...questionBlocks(q, starts[i] ?? from)));
  }
  return { title: `${lesson.title} – Reading test`, blocks };
}

/** Each number's answer, as a learner would write it. */
function answers(q: Question, start: number): { label: string; answer: string }[] {
  const g = q.grading;
  switch (g.type) {
    case "TRUE_FALSE_NOT_GIVEN":
    case "YES_NO_NOT_GIVEN":
      return [{ label: String(start), answer: g.answer.replace("_", " ") }];
    case "SINGLE_CHOICE":
      return [{ label: String(start), answer: letter(g.correctOption) }];
    case "MULTIPLE_CHOICE": {
      const choose = q.type === "MULTIPLE_CHOICE" ? q.prompt.choose : g.correctOptions.length;
      const letters = g.correctOptions.map(letter).join(", ");
      return [{ label: `${start}–${start + choose - 1}`, answer: `${letters} (in either order)` }];
    }
    case "SHORT_ANSWER":
      return [{ label: String(start), answer: g.accepted.join(" / ") }];
    case "MATCHING": {
      if (q.type !== "MATCHING") return [];
      const items = q.prompt.items;
      return items.map((item, i) => {
        const option = g.matches.find((m) => m.itemId === item.itemId)?.option ?? 0;
        const mark = optionMark(q, option);
        const content = q.options[option]?.trim() ?? "";
        return { label: String(start + i), answer: content && content !== mark ? `${mark} (${content})` : mark };
      });
    }
    case "COMPLETION":
    case "GAP_FILL":
      return g.gaps.map((gap, i) => ({ label: String(start + i), answer: gap.accepted.join(" / ") }));
  }
}

/** The answer key: every number's answer, then the editor's explanation as written. */
export function answerKey(lesson: DownloadLesson): LessonDocument {
  const blocks: Block[] = [{ type: "title", text: `${lesson.title} – Answer key` }];
  for (const { set, from, to, starts } of numbered(lesson.sets)) {
    blocks.push({ type: "heading", text: range(from, to) });
    set.questions.forEach((q, i) => {
      for (const a of answers(q, starts[i] ?? from)) {
        blocks.push({ type: "paragraph", label: a.label, runs: [text(a.answer, { bold: true })] });
      }
      for (const line of (q.explanation ?? "").split("\n")) {
        if (line.trim()) blocks.push({ type: "paragraph", indent: 1, runs: [text(line.trim(), { muted: true })] });
      }
    });
  }
  return { title: `${lesson.title} – Answer key`, blocks };
}

const KIND_ORDER = ["KEYWORD", "COLLOCATION", "PHRASAL_VERB", "IDIOM", "STRUCTURE", "PARAPHRASE"] as const;
const KIND_HEADING: Record<string, string> = {
  KEYWORD: "Vocabulary",
  COLLOCATION: "Phrases & collocations",
  PHRASAL_VERB: "Phrasal verbs",
  IDIOM: "Idioms",
  STRUCTURE: "Useful structures",
  PARAPHRASE: "Paraphrase pairs",
};

export const languageName = (code: string) => {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
};

/** The vocabulary: the editor's sheet, grouped by kind, with the meanings and translations in `language`. */
export function vocabulary(lesson: DownloadLesson, language: string): LessonDocument {
  const blocks: Block[] = [
    { type: "title", text: `${lesson.title} – Vocabulary` },
    { type: "subtitle", text: `Meanings and translations in ${languageName(language)}` },
  ];
  const tr = (list: { language: string; text: string }[]) => list.find((t) => t.language === language)?.text;
  let n = 1;
  for (const kind of KIND_ORDER) {
    const items = lesson.lexicalItems.filter((i) => i.kind === kind);
    if (!items.length) continue;
    blocks.push({ type: "heading", text: KIND_HEADING[kind] ?? kind });
    for (const item of items) {
      const own = item.languages.find((l) => l.language === language);
      const head: Run[] = [text(item.text, { bold: true })];
      if (item.pairedWith) head.push(text(" ↔ "), text(item.pairedWith, { italic: true }));
      if (item.partOfSpeech) head.push(text(` (${item.partOfSpeech})`));
      if (item.pronunciation) head.push(text(` ${item.pronunciation}`, { muted: true }));
      if (own?.meaning) head.push(text(` – ${own.meaning}`));
      if (item.question) head.push(text(` (${item.question})`, { muted: true }));
      blocks.push({ type: "paragraph", label: `${n++}.`, runs: head });
      const line = (runs: Run[], indent = 1) => blocks.push({ type: "paragraph", indent, runs });
      if (item.definition) line([text(item.definition)]);
      if (own?.definition) line([text(own.definition, { muted: true })]);
      if (item.usage) line([text("Usage: ", { bold: true }), text(item.usage)]);
      item.examples.forEach((e, i) => {
        line([text(i === 0 ? "Example: " : "", { bold: true }), text(e.text, { italic: true })]);
        const t = tr(e.translations);
        if (t) line([text(`→ ${t}`, { muted: true })]);
      });
      if (item.synonyms.length) {
        line([text("Synonyms:", { bold: true })]);
        for (const s of item.synonyms) {
          const t = tr(s.translations);
          line(
            [
              text(s.text, { bold: true }),
              ...(s.note ? [text(` – ${s.note}`)] : []),
              ...(t ? [text(` (${t})`, { muted: true })] : []),
            ],
            2
          );
        }
      }
      for (const note of own?.notes ?? []) {
        line([text("Note: ", { bold: true }), text(note.text)]);
        if (note.translation) line([text(`→ ${note.translation}`, { muted: true })]);
      }
    }
  }
  return { title: `${lesson.title} – Vocabulary`, blocks };
}

/** Analysis Mode's colours as on the page (light theme): each part's background and its letter's ink. */
export const ROLE_COLOURS = {
  S: { name: "Subject", meaning: "who or what does the action", shade: "dce9fb", ink: "1f4e8c" },
  V: { name: "Verb", meaning: "the action or state, with its helpers", shade: "fbdde0", ink: "9b2333" },
  O: { name: "Object", meaning: "who or what receives the action", shade: "d9f1df", ink: "1d6b35" },
  C: { name: "Complement", meaning: "describes the subject or the object", shade: "eadffa", ink: "5b3a96" },
  A: { name: "Adverbial", meaning: "when, where, how or why", shade: "fcebc9", ink: "7a4a0a" },
} as const;
const CLAUSE_NAME = { relative: "Relative clause", adverbial: "Adverbial clause", noun: "Noun clause" } as const;

/**
 * One paragraph as Analysis Mode shows it: each part shaded in its colour with its letter before it, each clause in
 * brackets with its label; sentences without an approved analysis stay plain.
 */
export function markedRuns(paragraph: DownloadParagraph): Run[] {
  const chars = [...paragraph.text];
  const parts = paragraph.analyses.flatMap((a) => a.parts);
  const clauses = paragraph.analyses.flatMap((a) => a.clauses);
  const cuts = new Set([
    0,
    chars.length,
    ...parts.flatMap((p) => [p.start, p.end]),
    ...clauses.flatMap((c) => [c.start, c.end]),
  ]);
  const points = [...cuts].filter((n) => n >= 0 && n <= chars.length).sort((a, b) => a - b);
  const runs: Run[] = [];
  points.forEach((at, i) => {
    const closing = clauses.filter((c) => c.end === at).length;
    for (let n = 0; n < closing; n++) runs.push({ text: "]", muted: true });
    for (const c of clauses.filter((c) => c.start === at)) {
      runs.push({ text: `${CLAUSE_NAME[c.kind]}${c.role ? ` · ${c.role}` : ""} `, sup: true, muted: true });
      runs.push({ text: "[", muted: true });
    }
    const part = parts.find((p) => p.start === at);
    if (part) runs.push({ text: part.role, sup: true, bold: true, color: ROLE_COLOURS[part.role].ink });
    const next = points[i + 1];
    if (next === undefined) return;
    const piece = chars.slice(at, next).join("");
    const inside = parts.find((p) => p.start <= at && next <= p.end);
    if (piece) runs.push(inside ? { text: piece, shade: ROLE_COLOURS[inside.role].shade } : { text: piece });
  });
  return runs;
}

/** What each Analysis Mode colour, letter and bracket means, each letter in its colour as on the page. */
function analysisLegend(): Block[] {
  return [
    // The legend, each letter in its colour as on the page.
    ...(Object.keys(ROLE_COLOURS) as (keyof typeof ROLE_COLOURS)[]).map((r): Block => ({
      type: "marked",
      runs: [
        { text: ` ${r} `, bold: true, color: ROLE_COLOURS[r].ink, shade: ROLE_COLOURS[r].shade },
        text(` ${ROLE_COLOURS[r].name}`, { bold: true }),
        text(` – ${ROLE_COLOURS[r].meaning}`, { muted: true }),
      ],
    })),
    {
      type: "marked",
      runs: [
        text("[ … ]", { bold: true }),
        text(
          " a clause: a relative clause describes a noun; an adverbial clause (A) says when, why or how; a noun clause works as a Subject (S), Object (O) or Complement (C).",
          { muted: true }
        ),
      ],
    },
  ];
}

/** The passage in Analysis Mode, with a legend: what each colour, letter and bracket means. */
export function analysisPassage(lesson: DownloadLesson): LessonDocument {
  const blocks: Block[] = [
    { type: "title", text: `${lesson.title} – Analysis Mode` },
    { type: "subtitle", text: "Each part of a sentence in its colour, its letter before it; clauses in brackets." },
    ...analysisLegend(),
    { type: "heading", text: "The passage" },
  ];
  const lettered = lesson.passage.length > 1;
  for (const [i, p] of lesson.passage.entries()) {
    blocks.push({ type: "marked", runs: lettered ? [paragraphMark(i), ...markedRuns(p)] : markedRuns(p) });
  }
  return { title: `${lesson.title} – Analysis Mode`, blocks };
}

/** The sentence translations' colour on the page by default (Reading settings can change it). */
export const TRANSLATION_COLOR = "1f4e8c";
const LANGUAGE_NAME: Record<string, string> = { vi: "Vietnamese", fr: "French", de: "German" };

/** What the article download shows: the passage as the learner reads it, with these switches on. */
export type ArticleOptions = {
  /** The translation's language (each sentence's translation under it), or null for none. */
  translation: string | null;
  /** Analysis Mode: sentence parts coloured and lettered, clauses in brackets. */
  analysis: boolean;
  /** The translations' colour (hex, no #). */
  color: string;
  /** Where translations go: under each sentence, or (as "Paragraph by paragraph" shows them) under each paragraph. */
  layout?: "sentence" | "paragraph";
};

/** Part of a paragraph, from `from` to `to` (code points), with the analyses inside it moved to start at 0. */
function slice(p: DownloadParagraph, from: number, to: number): DownloadParagraph {
  const move = <T extends { start: number; end: number }>(s: T): T => ({
    ...s,
    start: s.start - from,
    end: s.end - from,
  });
  return {
    blockId: p.blockId,
    text: [...p.text].slice(from, to).join(""),
    analyses: p.analyses
      .filter((a) => a.start >= from && a.end <= to)
      .map((a) => ({ ...move(a), parts: a.parts.map(move), clauses: a.clauses.map(move) })),
  };
}

/**
 * A paragraph cut at its translated sentences: each piece of text, with its translation when it has one. Text no
 * translation covers stays, untranslated, in its place.
 */
function pieces(p: DownloadParagraph, translations: DownloadTranslation[]) {
  const length = [...p.text].length;
  const own = translations.filter((t) => t.blockId === p.blockId && t.end <= length).sort((a, b) => a.start - b.start);
  const out: { from: number; to: number; translation: string | null }[] = [];
  let at = 0;
  for (const t of own) {
    if (t.start < at) continue;
    if (t.start > at) out.push({ from: at, to: t.start, translation: null });
    out.push({ from: t.start, to: t.end, translation: t.text });
    at = t.end;
  }
  if (at < length) out.push({ from: at, to: length, translation: null });
  return out.filter((x) => [...p.text].slice(x.from, x.to).join("").trim());
}

/**
 * The passage as the learner reads it (ADR 0013, update 2026-12-05): the title, summary and paragraphs, lettered "[A] …",
 * with whatever is switched on. With the translation, each sentence's translation comes under it, in the learner's
 * translation colour; with Analysis Mode, each part is coloured and lettered, clauses in brackets, and a legend comes
 * first; with both, both.
 */
export function article(lesson: DownloadLesson, options: ArticleOptions): LessonDocument {
  const language = options.translation ? (LANGUAGE_NAME[options.translation] ?? options.translation) : null;
  const translations = options.translation ? lesson.translations.filter((t) => t.locale === options.translation) : [];
  const analysis = options.analysis && lesson.analysed;
  const with_ = [language ? `${language} translation` : null, analysis ? "Analysis Mode" : null].filter(Boolean);
  const title = with_.length ? `${lesson.title} – with ${with_.join(" and ")}` : lesson.title;
  const blocks: Block[] = [{ type: "title", text: lesson.title }];
  if (lesson.summary) blocks.push({ type: "subtitle", text: lesson.summary });
  if (analysis) blocks.push(...analysisLegend(), { type: "heading", text: "The passage" });
  const lettered = lesson.passage.length > 1;
  // A paragraph (or its first sentence) starts with its letter, "[A] …", when the passage has several.
  const sentence = (p: DownloadParagraph, mark: Run | null): Block =>
    analysis
      ? { type: "marked", runs: mark ? [mark, ...markedRuns(p)] : markedRuns(p) }
      : { type: "paragraph", runs: mark ? [mark, text(p.text.trim())] : [text(p.text.trim())] };
  for (const [i, p] of lesson.passage.entries()) {
    const mark = lettered ? paragraphMark(i) : null;
    if (!language) {
      blocks.push(sentence(p, mark));
      continue;
    }
    // Paragraph by paragraph: the whole paragraph, then its sentences' translations together under it.
    if (options.layout === "paragraph") {
      blocks.push(sentence(p, mark));
      const together = pieces(p, translations)
        .flatMap((piece) => (piece.translation ? [piece.translation] : []))
        .join(" ");
      if (together) blocks.push({ type: "paragraph", runs: [text(together, { color: options.color })] });
      continue;
    }
    // Sentence by sentence, each translation under its sentence; the paragraph's letter starts its first sentence.
    for (const [j, piece] of pieces(p, translations).entries()) {
      blocks.push(sentence(slice(p, piece.from, piece.to), j === 0 ? mark : null));
      if (piece.translation) {
        blocks.push({ type: "paragraph", runs: [text(piece.translation, { color: options.color })] });
      }
    }
  }
  return { title, blocks };
}
