import type { ReactNode } from "react";

/** A checked text and its mistakes; positions count code points into `original` (AGENTS.md §5.2). */
export type Marked = {
  original: string;
  issues: readonly {
    start: number;
    end: number;
    original: string;
    suggestion: string;
    label: string;
    explanation: string;
  }[];
};

/** The learner's message with each error in red (crossed out) and its fix in green, and why, folded away. */
export function Correction({ correction, title = "Correction" }: { correction: Marked; title?: string }) {
  const { original, issues } = correction;
  const parts: ReactNode[] = [];
  const chars = Array.from(original); // positions count code points (AGENTS.md §5.2)
  let at = 0;
  const sorted = [...issues].sort((a, b) => a.start - b.start || a.end - b.end);
  sorted.forEach((issue, n) => {
    if (issue.start < at) return;
    parts.push(chars.slice(at, issue.start).join(""));
    const wrong = chars.slice(issue.start, issue.end).join("");
    if (wrong) {
      parts.push(
        issue.suggestion || issue.label !== "Check the spelling" ? (
          <del key={`d${n}`} className="rounded bg-bad-soft px-0.5 text-bad decoration-2">
            <span className="sr-only">wrong: </span>
            {wrong}
          </del>
        ) : (
          <mark key={`m${n}`} className="rounded bg-bad-soft px-0.5 text-bad underline decoration-wavy">
            <span className="sr-only">check the spelling: </span>
            {wrong}
          </mark>
        )
      );
    }
    if (issue.suggestion) {
      parts.push(
        <ins key={`i${n}`} className="ml-0.5 rounded bg-good-soft px-0.5 font-semibold text-good no-underline">
          <span className="sr-only">{wrong ? "fix: " : "add: "}</span>
          {issue.suggestion}
        </ins>,
        issue.start === issue.end ? " " : ""
      );
    }
    at = issue.end;
  });
  parts.push(chars.slice(at).join(""));
  return (
    <div className="w-full rounded-2xl border border-line bg-paper px-4 py-3 text-sm" aria-label={title}>
      <p className="mb-1 text-xs font-bold uppercase tracking-wide text-muted">
        <span aria-hidden="true">✏️ </span>
        {title}
      </p>
      <p className="leading-relaxed">{parts}</p>
      <details className="mt-2 text-muted">
        <summary className="cursor-pointer font-semibold text-accent">Why?</summary>
        <ul className="mt-1 flex flex-col gap-1">
          {sorted.map((i, n) => (
            <li key={n}>
              <span className="font-semibold text-ink">
                {i.original || "…"}
                {i.suggestion ? ` → ${i.suggestion}` : ""}
              </span>{" "}
              ({i.label}): {i.explanation}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
