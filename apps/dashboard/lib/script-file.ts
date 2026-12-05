import type { JSONContent } from "@tiptap/core";

/**
 * Reads a lesson's script file (ADR 0012): the first line is the title, a short second line the summary, then one
 * paragraph per line. A file with labels ("Title:", "Topic:", "Summary:", "Passage:"; ADR 0030) is read by its labels.
 * Paragraph letters at the start of a paragraph ("[A] - For most…", "A  For most…") are kept beside the paragraph,
 * not in its text (ADR 0036): the editor and the reading page show them in a circle, and the voice-over skips them. **Bold** words (the lesson's keywords) stay bold: in a
 * .txt they're marked **like this**, and a .docx's own bold is read the same way.
 */
export type ScriptFile = {
  title: string | null;
  summary: string | null;
  paragraphs: string[];
  /** Each paragraph's letter ("A" for "[A] - …"), or null: as many as the paragraphs. */
  labels: (string | null)[];
  /** "Topic: Animal Behaviour" (several may be separated by commas); matched to the site's topics by the page. */
  topics: string[];
  /** "Level: B2", when the file says one. */
  level: string | null;
};

/**
 * A labelled line: "Title: …", "Summary: …", "Topic: …", "Level: …", or "Passage:" / "Content:" / "Text:" before the
 * paragraphs. Word often makes the label bold, so "**Title:** …" counts too.
 */
const LABELLED = /^(?:\*\*)?\s*(title|summary|topics?|level|passage|content|text)\s*:\s*(?:\*\*)?\s*(.*)$/i;

// "A  For most…", "A. For…", "A) For…" or a bold "**A** For…" (Word documents often make the letter bold).
const LETTER =
  /^(?:\*\*\[?([A-Z])\]?\*\*\s*(?:[-–—:.]\s*)?|\[([A-Z])\]\s*(?:[-–—:.]\s*)?|([A-Z])(?:[.)]\s*|\s*[-–—]\s+|\s{2,}|\t\s*))(?=[^\s\-–—:.])/;
/** A paragraph's letter at its start ("[A] - …", "A  …", "**A** …"): the letter, and the paragraph without it. */
function lettered(line: string): { label: string | null; text: string } {
  const m = LETTER.exec(line);
  return m ? { label: m[1] ?? m[2] ?? m[3] ?? null, text: line.slice(m[0].length) } : { label: null, text: line };
}
const SMALL = new Set(["a", "an", "the", "of", "and", "or", "in", "on", "at", "to", "for", "by", "with", "from"]);

const tidy = (s: string) =>
  s
    .replace(/__(.+?)__/g, "**$1**")
    .replace(/\s+/g, " ")
    .trim();
/** Without the bold marks, for the title and summary. */
const plain = (s: string) => tidy(s).replace(/\*\*/g, "");

/** "THE VANISHING DARK" → "The Vanishing Dark"; a title that isn't all capitals stays as it is. */
function titleCase(s: string) {
  if (s !== s.toUpperCase() || !/\p{L}/u.test(s)) return s;
  return s
    .toLowerCase()
    .split(" ")
    .map((w, i) => (i > 0 && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

/** A heading line: short, not a paragraph (no IELTS letter, no full stop at the end). */
const isHeading = (line: string) => line.length <= 150 && !LETTER.test(line) && !/[.!?:]$/.test(line);
/** A summary line under the title: a heading, or a short question ("Do animals mourn their dead…?"). */
const isSummary = (line: string) =>
  line.length <= 200 && !LETTER.test(line) && (isHeading(line) || /\?\**$/.test(line));

export function parseScriptFile(text: string): ScriptFile {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  // Labels near the top ("Title:", "Topic:", "Summary:"…): read by its labels.
  if (lines.slice(0, 6).some((l) => /^(title|summary|topics?|level)$/i.test(LABELLED.exec(l)?.[1] ?? ""))) {
    return labelled(lines);
  }
  let title: string | null = null;
  let summary: string | null = null;
  // A title (and a summary) only when the text has paragraphs after them.
  if (lines.length > 1 && isHeading(lines[0] ?? "")) {
    title = titleCase(plain(lines.shift() ?? ""));
    if (lines.length > 1 && isSummary(lines[0] ?? "")) summary = plain(lines.shift() ?? "");
  }
  const read: ScriptFile = { title, summary, paragraphs: [], labels: [], topics: [], level: null };
  for (const line of lines) addParagraph(read, line);
  return read;
}

/**
 * A file with labels: the labelled lines fill their fields; every other line is a paragraph of the passage, except an
 * unlabelled title or summary line before the passage starts.
 */
function labelled(lines: string[]): ScriptFile {
  const read: ScriptFile = { title: null, summary: null, paragraphs: [], labels: [], topics: [], level: null };
  let inPassage = false;
  for (const line of lines) {
    const m = LABELLED.exec(line);
    const label = m?.[1]?.toLowerCase();
    // Inside the passage only the passage's own labels are labels: a paragraph may start "Text: …".
    if (m && label && (!inPassage || ["title", "summary", "topic", "topics", "level"].includes(label))) {
      const value = plain(m[2] ?? "");
      if (label === "title") read.title = value ? titleCase(value) : null;
      else if (label === "summary") read.summary = value || null;
      else if (label === "topic" || label === "topics") {
        read.topics.push(...value.split(/\s*[,;/]\s*/).filter(Boolean));
      } else if (label === "level") read.level = /\b(A1|A2|B1|B2|C1|C2)\b/i.exec(value)?.[1]?.toUpperCase() ?? null;
      else {
        inPassage = true;
        addParagraph(read, value);
      }
      continue;
    }
    // Before the passage, unlabelled lines may still be the title and the summary (a file that labels only some).
    if (!inPassage && !read.paragraphs.length && !LETTER.test(line)) {
      if (!read.title && isHeading(line)) {
        read.title = titleCase(plain(line));
        continue;
      }
      if (!read.summary && isSummary(line)) {
        read.summary = plain(line);
        continue;
      }
    }
    addParagraph(read, line);
  }
  return read;
}

/** A paragraph line: its letter (if it starts with one) beside it, its text tidied. */
function addParagraph(read: ScriptFile, line: string) {
  const { label, text } = lettered(line);
  const paragraph = tidy(text);
  if (!paragraph) return;
  read.paragraphs.push(paragraph);
  read.labels.push(label);
}

/** A paragraph's text runs: **bold** parts get the bold mark; a stray ** is dropped. */
function textRuns(paragraph: string): JSONContent[] {
  const runs: JSONContent[] = [];
  let last = 0;
  const add = (text: string, bold: boolean) => {
    const clean = text.replace(/ ?\*\* ?/g, " ").replace(/ {2,}/g, " ");
    if (clean)
      runs.push(bold ? { type: "text", text: clean, marks: [{ type: "bold" }] } : { type: "text", text: clean });
  };
  for (const m of paragraph.matchAll(/\*\*(.+?)\*\*/g)) {
    add(paragraph.slice(last, m.index), false);
    add(m[1] ?? "", true);
    last = m.index + m[0].length;
  }
  add(paragraph.slice(last), false);
  return runs;
}

/** The paragraphs as the editor's document, each with its own block id (as the editor gives new paragraphs). */
export function scriptDocument(paragraphs: string[], labels: (string | null)[] = []): JSONContent {
  const id = () => `b${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  return {
    type: "doc",
    content: paragraphs.map((text, i) => ({
      type: "paragraph",
      attrs: labels[i] ? { id: id(), label: labels[i] } : { id: id() },
      content: textRuns(text),
    })),
  };
}
