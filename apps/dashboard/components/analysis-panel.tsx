"use client";

import type { AnalysisApproval, DraftAnalysisFieldsFragment } from "@english/graphql";
import {
  AnalysedSentence,
  AnalysisLegend,
  CLAUSES,
  ROLE_ORDER,
  ROLES,
  tokensOf,
  type Clause,
  type ClauseKind,
  type Part,
  type Role,
} from "@english/ui";
import { useCallback, useEffect, useState, useTransition } from "react";
import * as actions from "../app/(editor)/lessons/[id]/actions";
import type { SectionState } from "./editor-section";
import { Working } from "./working";

type Sentence = DraftAnalysisFieldsFragment["sentences"][number];
type Shape = { parts: Part[]; clauses: Clause[] };
type Span = { start: number; end: number };

export const emptyAnalysis: DraftAnalysisFieldsFragment = { state: "IDLE", sentences: [] };

/** The Analysis section's header: where it stands. Analysis Mode is optional for publishing. */
export function analysisSummary(data: DraftAnalysisFieldsFragment): { summary: string; state: SectionState } {
  const total = data.sentences.length;
  const approved = data.sentences.filter((s) => s.analysis?.status === "APPROVED").length;
  const drafts = data.sentences.filter((s) => s.analysis?.status === "DRAFT").length;
  if (data.state === "WORKING") return { summary: "Drafting the analysis…", state: "busy" };
  if (!total || (!approved && !drafts)) return { summary: "Optional · sentence parts and clauses", state: "todo" };
  return {
    summary: `${approved} of ${total} sentences approved${drafts ? ` · ${drafts} to check` : ""}`,
    state: approved === total ? "done" : "working",
  };
}

/** The words of `span` (no spaces or punctuation at its ends), or null when it has none. */
function snap(sentence: Sentence, span: Span): Span | null {
  const words = tokensOf(sentence.source, sentence.start).filter(
    (t) => t.word && t.start >= span.start && t.end <= span.end
  );
  const first = words[0];
  const last = words.at(-1);
  return first && last ? { start: first.start, end: last.end } : null;
}

/** The parts with `span` cut out of them (what's left on either side stays). */
function cut(sentence: Sentence, parts: Part[], span: Span): Part[] {
  return parts.flatMap((p) => {
    if (p.end <= span.start || p.start >= span.end) return [p];
    return [snap(sentence, { start: p.start, end: span.start }), snap(sentence, { start: span.end, end: p.end })]
      .filter((s): s is Span => s !== null)
      .map((s) => ({ role: p.role, ...s }));
  });
}

/**
 * Analysis Mode (ADR 0019): each sentence's parts (Subject, Verb, Object, Complement, Adverbial) and clauses. The
 * worker drafts them from the grammar, marking doubtful sentences "Check"; editors correct and approve. Learners see
 * approved sentences only, coloured when they turn Analysis Mode on. Changed sentences are drafted again on save.
 */
export function AnalysisPanel({
  resourceId,
  localizationId,
  lockVersion,
  editable,
  saved,
  hasScript,
  ensureSaved,
  data,
  onData: setData,
}: {
  resourceId: string;
  localizationId: string;
  lockVersion: number;
  editable: boolean;
  saved: boolean;
  hasScript: boolean;
  ensureSaved: () => Promise<boolean>;
  data: DraftAnalysisFieldsFragment;
  onData: (data: DraftAnalysisFieldsFragment) => void;
}) {
  const [edits, setEdits] = useState<Record<string, Shape>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [picked, setPicked] = useState<{ from: number; to: number } | null>(null);
  const [onlyToCheck, setOnlyToCheck] = useState(false);
  const [message, setMessage] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [pending, start] = useTransition();

  const refresh = useCallback(async () => {
    const r = await actions.draftAnalysis(resourceId);
    if (r.ok) setData(r.analysis);
    else setMessage({ tone: "bad", text: r.message });
  }, [resourceId, setData]);

  useEffect(() => {
    let live = true;
    void actions.draftAnalysis(resourceId).then((r) => {
      if (live && r.ok) setData(r.analysis);
    });
    return () => {
      live = false;
    };
  }, [lockVersion, resourceId, setData]);

  useEffect(() => {
    if (data.state !== "WORKING") return;
    const timer = setInterval(() => void refresh(), 3000);
    return () => clearInterval(timer);
  }, [data.state, refresh]);

  const shapeOf = (a: NonNullable<Sentence["analysis"]>): Shape =>
    edits[a.id] ?? { parts: a.parts.map((p) => ({ ...p })), clauses: a.clauses.map((c) => ({ ...c })) };
  const missing = data.sentences.filter((s) => !s.analysis).length;
  const drafts = data.sentences.filter((s) => s.analysis?.status === "DRAFT");
  const unsure = drafts.filter((s) => s.analysis?.unsure).length;
  const approved = data.sentences.filter((s) => s.analysis?.status === "APPROVED").length;
  const canAct = editable && saved && !pending && data.state !== "WORKING";
  // Worth a look: doubtful parses no editor has approved yet (auto-approved ones included, ADR 0032).
  const shown = data.sentences.filter(
    (s) => !onlyToCheck || (!!s.analysis?.unsure && (s.analysis.status === "DRAFT" || s.analysis.autoApproved))
  );

  function draftIt(redo: boolean) {
    start(async () => {
      if (!(await ensureSaved())) return;
      const r = await actions.startAnalysis(localizationId, redo);
      setMessage(r.ok ? null : { tone: "bad", text: r.message ?? "Something went wrong." });
      await refresh();
    });
  }

  function approve(sentences: Sentence[]) {
    const items: AnalysisApproval[] = sentences.flatMap((s) => {
      if (!s.analysis) return [];
      const shape = shapeOf(s.analysis);
      return [
        {
          id: s.analysis.id,
          parts: shape.parts.map(({ role, start, end }) => ({ role, start, end })),
          clauses: shape.clauses.map(({ kind, role, start, end }) => ({ kind, role: role ?? null, start, end })),
        },
      ];
    });
    if (!items.length) return;
    start(async () => {
      const r = await actions.approveAnalyses(localizationId, items);
      if (!r.ok) return setMessage({ tone: "bad", text: r.message });
      const done = new Set(items.map((i) => i.id));
      setEdits((now) => Object.fromEntries(Object.entries(now).filter(([id]) => !done.has(id))));
      setEditing(null);
      setPicked(null);
      setMessage({ tone: "good", text: `Approved ${r.count} sentence${r.count === 1 ? "" : "s"}.` });
      await refresh();
    });
  }

  /** The editor's chosen words, as a span of the sentence. */
  function chosen(s: Sentence): Span | null {
    if (!picked) return null;
    const tokens = tokensOf(s.source, s.start);
    const a = tokens[Math.min(picked.from, picked.to)];
    const b = tokens[Math.max(picked.from, picked.to)];
    return a && b ? { start: a.start, end: b.end } : null;
  }

  function change(s: Sentence, next: (shape: Shape, span: Span) => Shape) {
    const span = chosen(s);
    const a = s.analysis;
    if (!a || !span) return;
    setEdits((now) => ({ ...now, [a.id]: next(shapeOf(a), span) }));
    setPicked(null);
  }

  const markAs = (s: Sentence, role: Role | null) =>
    change(s, (shape, span) => ({
      ...shape,
      parts: [...cut(s, shape.parts, span), ...(role ? [{ role, ...span }] : [])].sort((a, b) => a.start - b.start),
    }));
  const addClause = (s: Sentence, kind: ClauseKind, role: Role | null) =>
    change(s, (shape, span) => ({
      ...shape,
      clauses: [
        ...shape.clauses.filter((c) => c.start !== span.start || c.end !== span.end),
        { kind, role, ...span },
      ].sort((a, b) => a.start - b.start || b.end - a.end),
    }));
  const removeClauses = (s: Sentence) =>
    change(s, (shape, span) => ({
      ...shape,
      clauses: shape.clauses.filter((c) => c.end <= span.start || c.start >= span.end),
    }));

  const button = "rounded-full px-3 py-1 text-sm font-semibold disabled:opacity-50";
  const toolShape = "rounded-full border border-line px-2.5 py-1 text-xs font-semibold hover:border-accent";
  const tool = `${toolShape} bg-surface`;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">
        Analysis Mode colours each sentence&apos;s parts for learners, and brackets its clauses. The grammar tool drafts
        it (free, on this computer); sentences it&apos;s unsure about are marked <strong>Check</strong>. Correct and
        approve them: learners see approved sentences only. Changed sentences are drafted again when you save the
        script.
      </p>
      <AnalysisLegend className="rounded-2xl border border-line bg-surface p-3" />

      <div className="flex flex-wrap items-center gap-2">
        {editable && data.state !== "WORKING" ? (
          <>
            {missing || !data.sentences.length ? (
              <button
                type="button"
                onClick={() => draftIt(false)}
                disabled={pending || !hasScript}
                title={hasScript ? undefined : "Write the script first"}
                className={`${button} bg-accent text-on-accent hover:bg-accent-strong`}
              >
                {pending
                  ? "Starting…"
                  : approved || drafts.length
                    ? `Draft the rest (${missing})`
                    : "Draft the analysis"}
              </button>
            ) : null}
            {drafts.length ? (
              <>
                <button
                  type="button"
                  onClick={() => draftIt(true)}
                  disabled={pending}
                  className={`${button} border border-line bg-surface hover:border-accent`}
                >
                  Draft unapproved again
                </button>
                <button
                  type="button"
                  onClick={() => approve(drafts)}
                  disabled={!canAct}
                  className={`${button} bg-accent text-on-accent hover:bg-accent-strong`}
                >
                  ✓ Approve all drafts ({drafts.length})
                </button>
              </>
            ) : null}
          </>
        ) : null}
        {data.sentences.length ? (
          <span className="ml-auto text-sm text-muted" aria-live="polite">
            {approved} approved · {drafts.length} to check{unsure ? ` (${unsure} marked Check)` : ""} · {missing} not
            drafted
          </span>
        ) : null}
      </div>
      {unsure ? (
        <label className="flex items-center gap-2 self-start text-sm">
          <input type="checkbox" checked={onlyToCheck} onChange={(e) => setOnlyToCheck(e.target.checked)} />
          Show only sentences marked Check
        </label>
      ) : null}

      {data.state === "WORKING" ? (
        <Working label="Drafting the analysis…" note="Usually a few seconds. You can keep working." rows={2} />
      ) : null}
      {data.state === "FAILED" ? (
        <p className="text-sm text-bad">The analysis couldn&apos;t be drafted. Try again.</p>
      ) : null}
      {!saved ? (
        <p className="text-sm text-bad">Save the script first: the analysis follows the saved script.</p>
      ) : null}
      {message ? (
        <p role="status" className={`text-sm ${message.tone === "bad" ? "text-bad" : "text-good"}`}>
          {message.text}
        </p>
      ) : null}

      {approved || drafts.length ? (
        <ol className="flex flex-col gap-2">
          {shown.map((s) => {
            const a = s.analysis;
            const key = `${s.blockId}:${s.start}`;
            if (!a) {
              return (
                <li key={key} className="rounded-2xl border border-line bg-surface p-3 text-sm text-muted">
                  {s.source} <span className="text-xs">(not drafted)</span>
                </li>
              );
            }
            const shape = shapeOf(a);
            const isEditing = editing === a.id;
            const edited = !!edits[a.id];
            return (
              <li
                key={key}
                aria-label={`Sentence: ${s.source}`}
                className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-3"
              >
                <div className="flex flex-wrap items-start gap-2">
                  <p className="flex-1 font-reading text-base">
                    <AnalysedSentence
                      text={s.source}
                      start={s.start}
                      parts={shape.parts}
                      clauses={shape.clauses}
                      selected={isEditing ? chosen(s) : null}
                      onWord={
                        isEditing
                          ? (i) => setPicked((p) => (p && p.from === p.to ? { ...p, to: i } : { from: i, to: i }))
                          : undefined
                      }
                    />
                  </p>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                      edited
                        ? "bg-sun text-on-pastel"
                        : a.status === "APPROVED"
                          ? "bg-good-soft text-good"
                          : a.unsure
                            ? "bg-bad-soft text-bad"
                            : "bg-sky text-on-pastel"
                    }`}
                  >
                    {edited
                      ? "Edited"
                      : a.status === "APPROVED"
                        ? a.autoApproved
                          ? a.unsure
                            ? "Auto-approved · check"
                            : "Auto-approved"
                          : "Approved"
                        : a.unsure
                          ? "Check"
                          : "Draft"}
                  </span>
                </div>
                {editable ? (
                  isEditing ? (
                    <div className="flex flex-col gap-2 rounded-xl bg-paper p-2 text-sm">
                      <p className="text-muted">
                        {picked
                          ? picked.from === picked.to
                            ? "Click the last word (or the same one), then choose what it is."
                            : "Now choose what the chosen words are."
                          : "Click the first word of a part or clause."}
                      </p>
                      <div role="group" aria-label="Mark the chosen words as" className="flex flex-wrap gap-1">
                        {ROLE_ORDER.map((r) => (
                          <button
                            key={r}
                            type="button"
                            disabled={!picked}
                            onClick={() => markAs(s, r)}
                            className={`${toolShape} ${ROLES[r].mark} disabled:opacity-50`}
                          >
                            {r} · {ROLES[r].name}
                          </button>
                        ))}
                        <button
                          type="button"
                          disabled={!picked}
                          onClick={() => markAs(s, null)}
                          className={`${tool} disabled:opacity-50`}
                        >
                          No part
                        </button>
                      </div>
                      <div role="group" aria-label="Bracket the chosen words as" className="flex flex-wrap gap-1">
                        {(
                          [
                            ["RELATIVE", null],
                            ["ADVERBIAL", "A"],
                            ["NOUN", "S"],
                            ["NOUN", "O"],
                            ["NOUN", "C"],
                          ] as [ClauseKind, Role | null][]
                        ).map(([kind, role]) => (
                          <button
                            key={`${kind}-${role}`}
                            type="button"
                            disabled={!picked}
                            onClick={() => addClause(s, kind, role)}
                            className={`${tool} disabled:opacity-50`}
                          >
                            [ {CLAUSES[kind].name}
                            {kind === "NOUN" ? ` · ${role}` : ""} ]
                          </button>
                        ))}
                        <button
                          type="button"
                          disabled={!picked}
                          onClick={() => removeClauses(s)}
                          className={`${tool} disabled:opacity-50`}
                        >
                          Remove brackets here
                        </button>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => approve([s])}
                          disabled={!canAct}
                          className={`${button} bg-accent text-on-accent hover:bg-accent-strong`}
                        >
                          ✓ Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEdits((now) => Object.fromEntries(Object.entries(now).filter(([id]) => id !== a.id)));
                            setEditing(null);
                            setPicked(null);
                          }}
                          className={`${button} border border-line bg-surface hover:border-accent`}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(a.id);
                          setPicked(null);
                        }}
                        disabled={!canAct}
                        className={`${button} border border-line bg-surface hover:border-accent`}
                      >
                        Correct
                      </button>
                      {a.status === "DRAFT" || edited ? (
                        <button
                          type="button"
                          onClick={() => approve([s])}
                          disabled={!canAct}
                          className={`${button} bg-accent text-on-accent hover:bg-accent-strong`}
                        >
                          ✓ Approve
                        </button>
                      ) : null}
                    </div>
                  )
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : null}
    </div>
  );
}
