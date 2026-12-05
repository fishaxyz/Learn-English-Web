/**
 * Paragraph labels (ADR 0036): a reading's paragraphs may be lettered, as exam-style passages are ("[A] - For most…",
 * or "A  For most…" in older files), so that questions can say "Which paragraph…". The letter is kept beside the
 * paragraph's text (`attrs.label`), never in it: the voice-over, the translations and Analysis Mode don't read it, and
 * the editor and the reading page show it as a letter in a circle.
 */

/**
 * A letter at the very start of a paragraph: "[A] - ", "[A]: ", "[A] ", or a bare capital followed by a dash, two or
 * more spaces or a tab ("A - ", "A  "). The paragraph's text must follow. Only the first character class is the label.
 */
export const PARAGRAPH_LABEL =
  /^\s*(?:\[([A-Z])\]\s*(?:[-–—:.]\s*)?|([A-Z])(?:\s*[-–—]\s+|\s{2,}|\t\s*))(?=[^\s\-–—:.])/;

/** The label at the start of `text` (if any) and the text after it. */
export function splitLabel(text: string): { label: string | null; rest: string; length: number } {
  const m = PARAGRAPH_LABEL.exec(text);
  if (!m) return { label: null, rest: text, length: 0 };
  return { label: (m[1] ?? m[2])!, rest: text.slice(m[0].length), length: m[0].length };
}

/** Labels are single capital letters. */
export const isParagraphLabel = (value: unknown): value is string => typeof value === "string" && /^[A-Z]$/.test(value);
