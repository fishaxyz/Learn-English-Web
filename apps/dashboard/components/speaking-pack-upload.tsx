"use client";

import type { CefrLevel, SpeakingPart } from "@english/graphql";
import { useId, useState, useTransition } from "react";
import * as actions from "../app/(editor)/speaking-bank/actions";
import { ListFileError } from "../lib/list-file";
import { guessFromName, parsePack, readPackFile, type Pack } from "../lib/speaking-pack";

const LEVELS: CefrLevel[] = ["A2", "B1", "B2", "C1"];
const PARTS: { id: SpeakingPart; label: string }[] = [
  { id: "PART_1", label: "Part 1 · Short everyday questions" },
  { id: "PART_2", label: "Part 2 · A “talk about…” card" },
  { id: "PART_3", label: "Part 3 · Discussion" },
];
const field =
  "rounded-xl border border-line bg-surface px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60";
const button =
  "rounded-full border border-line bg-surface px-4 py-1.5 text-sm font-semibold hover:border-accent disabled:opacity-50";
const primary =
  "rounded-full bg-accent px-4 py-1.5 text-sm font-semibold text-on-accent hover:bg-accent-strong disabled:opacity-50";

type Notice = { tone: "good" | "bad"; text: string } | null;

/**
 * Upload a question pack (ADR 0042, update): a .txt or .docx file of questions, each with its hints and up to three
 * sets of sample answers. The file is read here, shown for a check, then added to the bank as drafts.
 */
export function SpeakingPackUpload({
  siteId,
  level,
  part,
  topic,
  onChange,
  onDone,
}: {
  siteId: string;
  /** The level, part and topic the questions are added at: shared with the AI form, filled from the file name. */
  level: CefrLevel;
  part: SpeakingPart;
  topic: string;
  onChange: (change: { level?: CefrLevel; part?: SpeakingPart; topic?: string }) => void;
  onDone: (notice: Notice, imported: boolean) => void;
}) {
  const fileId = useId();
  const [pending, start] = useTransition();
  const [file, setFile] = useState<string | null>(null);
  const [pack, setPack] = useState<Pack | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guessed, setGuessed] = useState<string | null>(null);

  const pick = async (chosen: File | undefined) => {
    if (!chosen) return;
    setError(null);
    try {
      const read = parsePack(await readPackFile(chosen));
      const guess = guessFromName(chosen.name);
      onChange({
        ...(guess.level ? { level: guess.level } : {}),
        ...(guess.part ? { part: `PART_${guess.part}` as SpeakingPart } : {}),
      });
      setGuessed(
        guess.level || guess.part
          ? `Set from the file name: ${[guess.level, guess.part ? `Part ${guess.part}` : null].filter(Boolean).join(", ")}.`
          : null
      );
      setFile(chosen.name);
      setPack(read);
    } catch (e) {
      setPack(null);
      setFile(null);
      setError(e instanceof ListFileError ? e.message : "That file couldn't be read.");
    }
  };
  const reset = () => {
    setPack(null);
    setFile(null);
    setGuessed(null);
  };
  const questions = pack?.questions ?? [];

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">
        Each question starts with <code>[Question 1] - …</code>, then its <code>[Hints]:</code> and up to three{" "}
        <code>[Samples 1]:</code> with a <code>[Natural]:</code> and an <code>[Academic]:</code> answer. The questions
        arrive in Drafts with their hints and samples; approving a question makes it live with them.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Level
          <select className={field} value={level} onChange={(e) => onChange({ level: e.target.value as CefrLevel })}>
            {LEVELS.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Part
          <select className={field} value={part} onChange={(e) => onChange({ part: e.target.value as SpeakingPart })}>
            {PARTS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm font-medium">
          Topic (optional)
          <input
            className={field}
            value={topic}
            placeholder="work, hometown, food…"
            onChange={(e) => onChange({ topic: e.target.value })}
          />
        </label>
      </div>
      {guessed ? <p className="text-xs text-muted">{guessed} Change them if they&apos;re wrong.</p> : null}
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor={fileId} className={`${button} cursor-pointer`}>
          📄 {file ? "Choose another file" : "Choose a question pack (.txt or .docx)"}
        </label>
        <input
          id={fileId}
          type="file"
          accept=".txt,.docx,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          className="sr-only"
          onChange={(e) => {
            void pick(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        {file ? <span className="text-sm font-medium">{file}</span> : null}
      </div>
      {error ? <p className="text-sm text-bad">{error}</p> : null}

      {pack ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-line bg-paper p-4">
          {pack.problems.length ? (
            <ul aria-label="Problems in the file" className="list-disc pl-5 text-sm text-bad">
              {pack.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          ) : null}
          {questions.length ? (
            <ol aria-label="Questions in the file" className="flex flex-col gap-1.5 text-sm">
              {questions.map((q) => (
                <li key={`${q.number}-${q.text}`} className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-semibold">{q.number}.</span>
                  <span>{q.text}</span>
                  <span className="text-xs text-muted">
                    {q.hints ? "💡 hints" : "no hints"} · {q.samples.length} sample set
                    {q.samples.length === 1 ? "" : "s"}
                    {q.prompts.length ? ` · ${q.prompts.length} prompts` : ""}
                  </span>
                </li>
              ))}
            </ol>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={primary}
              disabled={pending || !questions.length}
              onClick={() =>
                start(async () => {
                  const r = await actions.importQuestions(
                    siteId,
                    level,
                    part,
                    topic,
                    questions.map((q) => ({
                      text: q.text,
                      prompts: q.prompts,
                      hints: q.hints,
                      samples: q.samples,
                    }))
                  );
                  if (!r.ok) return onDone({ tone: "bad", text: r.message }, false);
                  const { added, skipped } = r.value;
                  reset();
                  onDone(
                    {
                      tone: added ? "good" : "bad",
                      text:
                        `Added ${added} question${added === 1 ? "" : "s"} to Drafts.` +
                        (skipped.length
                          ? ` Skipped ${skipped.length} the bank already has (or naming an exam): ${skipped.join(" · ")}`
                          : ""),
                    },
                    added > 0
                  );
                })
              }
            >
              📄 Add {questions.length} question{questions.length === 1 ? "" : "s"} to Drafts ({level} ·{" "}
              {PARTS.find((p) => p.id === part)?.label.split(" · ")[0]})
            </button>
            <button type="button" className={button} onClick={reset}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
