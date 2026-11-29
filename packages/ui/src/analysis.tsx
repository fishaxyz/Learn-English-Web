import { Fragment, type ReactNode } from "react";

/**
 * Analysis Mode (ADR 0019): a sentence's five kinds of part (SVOCA) and its subordinate clauses, as learners and
 * editors see them. Colours always come with their letter, so they're never the only sign.
 */
export type Role = "S" | "V" | "O" | "C" | "A";
export type ClauseKind = "RELATIVE" | "ADVERBIAL" | "NOUN";
export type Part = { role: Role; start: number; end: number };
export type Clause = { kind: ClauseKind; role?: Role | null; start: number; end: number };

export const ROLES: Record<Role, { name: string; meaning: string; mark: string; letter: string }> = {
  S: {
    name: "Subject",
    meaning: "who or what does the action",
    mark: "bg-role-s",
    letter: "text-role-s-ink",
  },
  V: {
    name: "Verb",
    meaning: "the action or state, with its helpers",
    mark: "bg-role-v",
    letter: "text-role-v-ink",
  },
  O: {
    name: "Object",
    meaning: "who or what receives the action",
    mark: "bg-role-o",
    letter: "text-role-o-ink",
  },
  C: {
    name: "Complement",
    meaning: "describes the subject or the object",
    mark: "bg-role-c",
    letter: "text-role-c-ink",
  },
  A: {
    name: "Adverbial",
    meaning: "when, where, how or why",
    mark: "bg-role-a",
    letter: "text-role-a-ink",
  },
};
export const ROLE_ORDER: Role[] = ["S", "V", "O", "C", "A"];

export const CLAUSES: Record<ClauseKind, { name: string; meaning: string }> = {
  RELATIVE: { name: "Relative clause", meaning: "describes a noun (who, which, that…)" },
  ADVERBIAL: { name: "Adverbial clause", meaning: "says when, why, how… (because, when, although…)" },
  NOUN: { name: "Noun clause", meaning: "works as a Subject or an Object (that…, what…, how…)" },
};

/** A clause's label: its kind, and the part it plays when it has one ("Noun clause · O"). */
export const clauseLabel = (c: Pick<Clause, "kind" | "role">) =>
  `${CLAUSES[c.kind].name}${c.role ? ` · ${c.role}` : ""}`;

/** The legend: what each colour and bracket means. */
export function AnalysisLegend({ className = "" }: { className?: string }) {
  return (
    <div className={`flex flex-col gap-2 font-sans text-sm ${className}`}>
      <ul className="flex flex-wrap gap-x-3 gap-y-1.5">
        {ROLE_ORDER.map((r) => (
          <li key={r} className="flex items-center gap-1.5">
            <span className={`rounded px-1.5 font-bold ${ROLES[r].mark} ${ROLES[r].letter}`}>{r}</span>
            <span>
              <strong className="font-semibold">{ROLES[r].name}</strong>{" "}
              <span className="text-muted">– {ROLES[r].meaning}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="text-muted">
        <span className="font-semibold text-ink">[ … ]</span> a clause inside the sentence:{" "}
        {(Object.keys(CLAUSES) as ClauseKind[]).map((k, i) => (
          <Fragment key={k}>
            {i ? "; " : ""}
            <span className="text-ink">{CLAUSES[k].name.toLowerCase()}</span> {CLAUSES[k].meaning}
          </Fragment>
        ))}
        .
      </p>
    </div>
  );
}

/** A sentence's words with their places (code points into the block): words, spaces and punctuation. */
export function tokensOf(text: string, offset: number) {
  const out: { text: string; start: number; end: number; word: boolean }[] = [];
  let at = offset;
  for (const piece of text.match(/[\p{L}\p{N}'’-]+|\s+|[^\p{L}\p{N}'’\s-]+/gu) ?? []) {
    const length = [...piece].length;
    out.push({ text: piece, start: at, end: at + length, word: /[\p{L}\p{N}]/u.test(piece) });
    at += length;
  }
  return out;
}

/**
 * A sentence coloured by its parts, its clauses in brackets with their labels (the dashboard's view; the reading
 * page colours the lesson text itself). `selected` marks words an editor has chosen; `onWord` makes words buttons.
 */
export function AnalysedSentence({
  text,
  start,
  parts,
  clauses,
  selected,
  onWord,
}: {
  text: string;
  start: number;
  parts: Part[];
  clauses: Clause[];
  selected?: { start: number; end: number } | null;
  onWord?: (index: number) => void;
}) {
  const tokens = tokensOf(text, start);
  const partAt = (at: number) => parts.find((p) => p.start <= at && at < p.end);
  const out: ReactNode[] = [];
  tokens.forEach((t, i) => {
    for (const c of clauses.filter((c) => c.start === t.start)) {
      out.push(
        <span key={`open-${c.start}-${c.end}`} aria-hidden="true" className="font-sans text-muted">
          <sup className="mr-0.5 text-[0.65em] font-semibold">{clauseLabel(c)}</sup>[
        </span>
      );
    }
    const part = partAt(t.start);
    const first = part && part.start === t.start;
    const chosen = selected && t.word && selected.start <= t.start && t.end <= selected.end;
    const role = part ? ROLES[part.role] : null;
    const look = `${role && (t.word || partAt(t.end - 1) === part) ? role.mark : ""} ${chosen ? "outline-2 outline-ink" : ""}`;
    const letter =
      first && role ? (
        <sup aria-hidden="true" className={`mr-0.5 font-sans text-[0.65em] font-bold ${role.letter}`}>
          {part.role}
        </sup>
      ) : null;
    out.push(
      onWord && t.word ? (
        <button
          key={t.start}
          type="button"
          onClick={() => onWord(i)}
          aria-pressed={!!chosen}
          className={`rounded-sm ${look}`}
        >
          {letter}
          {t.text}
        </button>
      ) : (
        <span key={t.start} className={`rounded-sm ${look}`}>
          {letter}
          {t.text}
        </span>
      )
    );
    for (const c of clauses.filter((c) => c.end === t.end)) {
      out.push(
        <span key={`close-${c.start}-${c.end}`} aria-hidden="true" className="font-sans text-muted">
          ]
        </span>
      );
    }
  });
  return <span className="leading-loose">{out}</span>;
}
