/**
 * Reads a speaking question pack (ADR 0042, update), as an admin uploads it (.txt or .docx):
 *
 *   [Question 1] - Do you work or are you a student?
 *   [Hints]:
 *   Ideas to think about:
 *   - Do I work, study, or do both?
 *   You could start with: "I'm a student. I'm studying ... at ..." – Tôi là sinh viên…
 *   Useful words and phrases:
 *   - work full-time – làm việc toàn thời gian
 *   Impressive sentence structures:
 *   - I hope to + verb: "In the future, I hope to work as a programmer." – Trong tương lai…
 *   [Samples 1]:
 *   [Natural]: I'm a student. …
 *   [Academic]: I am a university student. …
 *
 * Up to three [Samples N] per question. A part 2 card's prompts are bullet lines between the question and [Hints].
 * Lines may start with "- ", "• " or a number, or nothing (a .docx's own bullets are lost when its text is read).
 */

import { docxText, ListFileError, MAX_LIST_FILE } from "./list-file";

/**
 * A pack file's text: .txt or .docx, and a Word document saved under a .txt name (a .docx is a zip, which starts
 * with "PK") is read as Word.
 */
export async function readPackFile(file: { name: string; size: number; arrayBuffer(): Promise<ArrayBuffer> }) {
  if (file.size > MAX_LIST_FILE) throw new ListFileError("That file is too big: up to 5 MB.");
  const name = file.name.toLowerCase();
  if (!name.endsWith(".txt") && !name.endsWith(".docx")) throw new ListFileError("Choose a .txt or .docx file.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  return bytes[0] === 0x50 && bytes[1] === 0x4b ? docxText(bytes) : new TextDecoder().decode(bytes);
}

export type HintLine = { text: string; translation: string | null };
export type HintStructure = { pattern: string; example: string | null; translation: string | null };
export type Hints = { ideas: string[]; start: HintLine | null; words: HintLine[]; structures: HintStructure[] };
export type Answer = { text: string; note: string };
export type PackQuestion = {
  number: number;
  text: string;
  prompts: string[];
  hints: Hints | null;
  samples: { natural: Answer; academic: Answer }[];
};
export type Pack = { questions: PackQuestion[]; problems: string[] };

const QUESTION = /^\[\s*question\s*(\d+)\s*\]\s*[-–—:.]?\s*(.*)$/i;
const TAG = /^\[\s*(hints|samples?\s*(\d+)|natural|academic)\s*\]\s*:?\s*(.*)$/i;
const IDEAS = /^ideas(?: to think about)?\s*:\s*(.*)$/i;
const START = /^you could start with\s*:\s*(.*)$/i;
const WORDS = /^useful (?:words|vocabulary)(?: and phrases)?\s*:\s*(.*)$/i;
const STRUCTURES = /^(?:impressive )?sentence structures\s*:\s*(.*)$/i;
const SAY = /^you should say\s*:?\s*$/i;
const BULLET = /^\s*(?:[-*•‣◦]|\d+[.)])\s+/;
const MAX_SETS = 3;

const tidy = (s: string) => s.replace(/\s+/g, " ").trim();
const unquote = (s: string) =>
  tidy(s)
    .replace(/^["“”']+|["“”']+$/g, "")
    .trim();
const empty = (): Hints => ({ ideas: [], start: null, words: [], structures: [] });

/** "english – translation": split at the last spaced dash (en or em dash; a hyphen only if there's no other). */
export function splitTranslation(line: string): HintLine {
  const text = tidy(line);
  const dash = Math.max(text.lastIndexOf(" – "), text.lastIndexOf(" — "));
  const at = dash >= 0 ? dash : text.lastIndexOf(" - ");
  if (at <= 0) return { text, translation: null };
  return { text: tidy(text.slice(0, at)), translation: tidy(text.slice(at + 3)) || null };
}

/** `pattern: "example" – translation` (the example and translation are optional). */
export function parseStructure(line: string): HintStructure {
  const text = tidy(line);
  const found = /^(.*?):\s*["“](.+?)["”]\s*(?:[–—-]\s*(.*))?$/.exec(text);
  if (!found) {
    const { text: pattern, translation } = splitTranslation(text);
    return { pattern, example: null, translation };
  }
  return {
    pattern: tidy(found[1] ?? ""),
    example: tidy(found[2] ?? "") || null,
    translation: tidy(found[3] ?? "") || null,
  };
}

const hasHints = (h: Hints) => Boolean(h.ideas.length || h.start || h.words.length || h.structures.length);

/** The hints' lines (without the [Hints] tag), as in a pack; also how an admin edits a question's hints. */
export function parseHints(text: string): Hints | null {
  const hints = empty();
  let section: "ideas" | "words" | "structures" | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let m: RegExpExecArray | null;
    if ((m = IDEAS.exec(line))) {
      section = "ideas";
      if (m[1]?.trim()) hints.ideas.push(tidy(m[1]));
    } else if ((m = START.exec(line))) {
      section = null;
      if (m[1]?.trim()) {
        const s = splitTranslation(m[1]);
        hints.start = { text: unquote(s.text), translation: s.translation };
      }
    } else if ((m = WORDS.exec(line))) {
      section = "words";
      if (m[1]?.trim()) hints.words.push(splitTranslation(m[1]));
    } else if ((m = STRUCTURES.exec(line))) {
      section = "structures";
      if (m[1]?.trim()) hints.structures.push(parseStructure(m[1]));
    } else if (section) {
      const item = line.replace(BULLET, "");
      if (section === "ideas") hints.ideas.push(tidy(item));
      else if (section === "words") hints.words.push(splitTranslation(item));
      else hints.structures.push(parseStructure(item));
    }
  }
  return hasHints(hints) ? hints : null;
}

/** Hints back as lines, the way a pack writes them (for editing). */
export function hintsText(h: Hints | null | undefined): string {
  if (!h) return "";
  const out: string[] = [];
  const pair = (text: string, translation: string | null) => (translation ? `${text} – ${translation}` : text);
  if (h.ideas.length) out.push("Ideas to think about:", ...h.ideas.map((i) => `- ${i}`));
  if (h.start)
    out.push(`You could start with: "${h.start.text}"${h.start.translation ? ` – ${h.start.translation}` : ""}`);
  if (h.words.length) out.push("Useful words and phrases:", ...h.words.map((w) => `- ${pair(w.text, w.translation)}`));
  if (h.structures.length) {
    out.push(
      "Impressive sentence structures:",
      ...h.structures.map(
        (s) => `- ${s.pattern}${s.example ? `: "${s.example}"` : ""}${s.translation ? ` – ${s.translation}` : ""}`
      )
    );
  }
  return out.join("\n");
}

/** The questions in a pack's text, and what's wrong with any of them (in words an admin can act on). */
export function parsePack(text: string): Pack {
  const questions: PackQuestion[] = [];
  const problems: string[] = [];
  let q: (PackQuestion & { hintLines: string[] }) | null = null;
  let mode: "question" | "hints" | "samples" = "question";
  let set: { natural: Answer; academic: Answer } | null = null;
  let answer: Answer | null = null;

  const finish = () => {
    if (!q) return;
    const label = `Question ${q.number}`;
    if (!q.text) problems.push(`${label} has no question text.`);
    q.samples = q.samples.filter((s, i) => {
      if (!s.natural.text || !s.academic.text) {
        problems.push(`${label}, Samples ${i + 1}: needs both a [Natural] and an [Academic] answer.`);
        return false;
      }
      return true;
    });
    if (q.samples.length > MAX_SETS) {
      problems.push(`${label} has ${q.samples.length} sets of samples; only the first ${MAX_SETS} are kept.`);
      q.samples = q.samples.slice(0, MAX_SETS);
    }
    const { hintLines, ...rest } = q;
    if (rest.text) questions.push({ ...rest, hints: parseHints(hintLines.join("\n")) });
  };

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const head = QUESTION.exec(line);
    if (head) {
      finish();
      q = { number: Number(head[1]), text: tidy(head[2] ?? ""), prompts: [], hints: null, samples: [], hintLines: [] };
      mode = "question";
      set = null;
      answer = null;
      continue;
    }
    if (!q) continue; // anything before the first question (a title) is ignored
    const tag = TAG.exec(line);
    if (tag) {
      const name = (tag[1] ?? "").toLowerCase();
      const rest = tag[3] ?? "";
      answer = null;
      if (name === "hints") {
        mode = "hints";
        if (rest.trim()) q.hintLines.push(rest);
      } else if (name.startsWith("sample")) {
        mode = "samples";
        set = { natural: { text: "", note: "" }, academic: { text: "", note: "" } };
        q.samples.push(set);
      } else {
        if (!set) {
          // [Natural] without a [Samples N] before it: the first set.
          mode = "samples";
          set = { natural: { text: "", note: "" }, academic: { text: "", note: "" } };
          q.samples.push(set);
        }
        answer = name === "natural" ? set.natural : set.academic;
        answer.text = tidy(rest);
      }
      continue;
    }
    if (mode === "hints") q.hintLines.push(line);
    else if (mode === "samples" && answer)
      answer.text = tidy(`${answer.text} ${line}`); // a long answer's next line
    else if (mode === "question") {
      if (SAY.test(line)) continue;
      if (BULLET.test(line)) q.prompts.push(tidy(line.replace(BULLET, "")));
      else q.text = tidy(`${q.text} ${line}`);
    }
  }
  finish();
  if (!questions.length) problems.unshift('No questions found: each starts with a line like "[Question 1] - …".');
  return { questions, problems };
}

/** The level and part a pack's file name suggests, e.g. "IELTS-Speaking_Band5.0_Part1_…" → B1, part 1. */
export function guessFromName(name: string): { level: "A2" | "B1" | "B2" | "C1" | null; part: 1 | 2 | 3 | null } {
  const part = /part[\s_-]*([123])/i.exec(name);
  const band = /band[\s_-]*(\d(?:\.\d)?)/i.exec(name);
  const cefr = /(?:^|[^a-z])(a2|b1|b2|c1)(?:[^a-z0-9]|$)/i.exec(name);
  let level = (cefr?.[1]?.toUpperCase() ?? null) as "A2" | "B1" | "B2" | "C1" | null;
  if (!level && band) {
    const b = Number(band[1]);
    // IELTS bands to CEFR: 4–5 B1, 5.5–6.5 B2, 7+ C1 (the bank has no C2; below 4 is A2).
    level = b >= 7 ? "C1" : b >= 5.5 ? "B2" : b >= 4 ? "B1" : "A2";
  }
  return { level, part: part ? (Number(part[1]) as 1 | 2 | 3) : null };
}
