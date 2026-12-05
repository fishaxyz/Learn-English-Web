"use client";

import type { PreparationFieldsFragment } from "@english/graphql";
import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import * as actions from "../app/(editor)/lessons/[id]/actions";
import { Spinner } from "./editor-section";

type Preparation = PreparationFieldsFragment;

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "2:41" until then (never below 0:00). */
export function countdown(until: string | null | undefined, now: number) {
  const left = until ? Math.max(0, Math.ceil((new Date(until).getTime() - now) / 1000)) : 0;
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}

/** Each row's steps, in order: the chunk translations and their links are one row. */
const ROWS = [["TRANSLATE"], ["ANALYSIS"], ["CHUNKS", "LINKS"]] as const;
const rowOf = (step: Preparation["step"]) => ROWS.findIndex((r) => (r as readonly string[]).includes(step ?? ""));

type RowState = "done" | "making" | "waiting" | "next" | "idle";

/** One of the three parts: what it gives learners, and how far it has got. */
function Row({
  n,
  title,
  gives,
  done,
  of,
  state,
  startsIn,
  note,
}: {
  n: number;
  title: string;
  gives: string;
  done: number;
  of: number;
  state: RowState;
  startsIn: string;
  note?: string | null;
}) {
  const complete = state === "done" || (state === "idle" && of > 0 && done >= of);
  const label =
    state === "making"
      ? "Being made…"
      : state === "waiting"
        ? `Starts in ${startsIn} (a pause to rest the computer)`
        : state === "next"
          ? "Waiting its turn"
          : null;
  return (
    <li
      data-state={state}
      className={`flex items-start gap-3 rounded-2xl border bg-surface p-3 ${
        state === "making" || state === "waiting" ? "border-accent" : "border-line"
      }`}
    >
      <span
        aria-hidden="true"
        className={`grid size-7 shrink-0 place-items-center rounded-full text-sm font-bold ${
          complete ? "bg-good-soft text-good" : "bg-line/70 text-ink"
        }`}
      >
        {complete ? "✓" : n}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-semibold">{title}</span>
          <span className="text-sm text-muted">
            {of ? `${done} of ${plural(of, "sentence")}` : "—"}
            {note ? ` · ${note}` : ""}
          </span>
        </span>
        <span className="text-sm text-muted">{gives}</span>
        {label ? <span className="text-sm font-medium text-accent">{label}</span> : null}
      </span>
      {state === "making" ? <Spinner className="mt-1 size-4 shrink-0 text-accent" /> : null}
    </li>
  );
}

/**
 * Translation & grammar (ADR 0032, 0033): the Vietnamese translation, Analysis Mode and the chunk-by-chunk
 * translation, made automatically from the saved script, one step at a time with a pause after each, and approved as
 * they come. Opening the Publish step starts it. Shows how far each has got (publishing waits while they're being
 * made; the voice-over after a last pause), offers Try again when the local AI was down, and keeps the old panels
 * for reviewing and editing under "Review and edit".
 */
export function PreparationPanel({
  resourceId,
  localizationId,
  lockVersion,
  active,
  editable,
  data,
  onData,
  review,
  onFinished,
}: {
  resourceId: string;
  localizationId: string;
  /** A saved script is a new version: look again then. */
  lockVersion: number;
  /** The Publish step is open: the work starts (once per script). */
  active: boolean;
  editable: boolean;
  data: Preparation;
  onData: (data: Preparation) => void;
  /** The translation and Analysis Mode panels, to check and edit. */
  review: ReactNode;
  /** The work just finished: the review panels load what was made. */
  onFinished: () => void;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // The saved script this step was opened with, once its start was asked for: until then, "Starting…".
  const [startedFor, setStartedFor] = useState<number | null>(null);
  const starting = active && editable && startedFor !== lockVersion;
  const [now, setNow] = useState(() => Date.now());

  const refresh = useCallback(async () => {
    const r = await actions.draftPreparation(resourceId);
    if (r.ok) onData(r.preparation);
  }, [resourceId, onData]);

  // Opening the Publish step (with this saved script) starts the work, then shows where it stands.
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void (async () => {
      if (editable) {
        const r = await actions.startPreparation(localizationId);
        if (!cancelled && !r.ok) setMessage(r.message);
      }
      if (!cancelled) {
        await refresh();
        setStartedFor(lockVersion);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [active, editable, localizationId, lockVersion, refresh]);

  // When the work finishes, the review panels below load what was made.
  const wasWorking = useRef(data.working);
  useEffect(() => {
    if (wasWorking.current && !data.working) onFinished();
    wasWorking.current = data.working;
  }, [data.working, onFinished]);

  // While anything is being made or waiting out a pause, look again every few seconds; count the pause down.
  const waiting = data.working || !!data.voiceOverAt;
  useEffect(() => {
    if (!waiting) return;
    const look = setInterval(() => void refresh(), 4000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(look);
      clearInterval(tick);
    };
  }, [waiting, refresh]);

  const current = data.working ? rowOf(data.step) : -1;
  const stateOf = (row: number): RowState =>
    current < 0 ? "idle" : row < current ? "done" : row > current ? "next" : data.startsAt ? "waiting" : "making";
  const startsIn = countdown(data.startsAt, now);

  const missing =
    data.sentences > 0 &&
    (data.translated < data.sentences || data.analysed < data.sentences || data.chunked < data.chunkable);

  function again() {
    start(async () => {
      const r = await actions.prepareAgain(localizationId);
      setMessage(r.ok ? null : r.message);
      await refresh();
    });
  }

  return (
    <section
      id="translation-grammar"
      aria-labelledby="translation-grammar-title"
      className="flex flex-col gap-3 rounded-2xl border border-line bg-paper p-4"
    >
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 id="translation-grammar-title" className="text-lg font-bold">
          Translation &amp; grammar
        </h3>
        <span className="rounded-full bg-sky px-2 py-0.5 text-xs font-semibold text-on-pastel">Automatic</span>
      </header>
      <p className="text-sm text-muted">
        Made for you from the saved script when you open this step, one at a time with a short pause after each so the
        computer can rest, and approved as they come: nothing to press. A new script redoes only the sentences that
        changed.
      </p>
      <ol className="flex flex-col gap-2">
        <Row
          n={1}
          title="Vietnamese translation"
          gives="Learners can show each sentence's translation."
          done={data.translated}
          of={data.sentences}
          state={stateOf(0)}
          startsIn={startsIn}
        />
        <Row
          n={2}
          title="Grammar colours (Analysis Mode)"
          gives="Each sentence's Subject, Verb, Object, Complement and Adverbial in colour."
          done={data.analysed}
          of={data.sentences}
          state={stateOf(1)}
          startsIn={startsIn}
          note={data.unsure ? `${plural(data.unsure, "sentence")} worth a look` : null}
        />
        <Row
          n={3}
          title="Chunk-by-chunk translation"
          gives="Each coloured part with its own Vietnamese, built on steps 1 and 2."
          done={data.chunked}
          of={data.chunkable}
          state={stateOf(2)}
          startsIn={startsIn}
        />
      </ol>

      {data.working && !starting ? (
        <p id="preparation-status" role="status" className="flex items-center gap-2 text-sm font-medium">
          <Spinner className="size-4 text-accent" />
          {data.startsAt
            ? `Step ${current + 1} of 3 starts in ${startsIn}: a pause between steps to rest the computer.`
            : `Step ${current + 1} of 3 is being made by the local AI, one step at a time.`}{" "}
          Publishing waits until all three are done.
        </p>
      ) : starting ? (
        <p className="flex items-center gap-2 text-sm text-muted">
          <Spinner className="size-4 text-accent" />
          Starting…
        </p>
      ) : !data.sentences ? (
        <p className="text-sm text-muted">Write and save the script first.</p>
      ) : missing ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-sun/50 p-3 text-sm text-on-pastel">
          <span id="preparation-status" role="status" className="flex-1">
            {data.usedLanguageModel === false
              ? "The local AI wasn't running, so some sentences have no translation yet. Start it, then try again."
              : "Some sentences couldn't be done. Try again, or publish without them."}
          </span>
          {editable ? (
            <button
              type="button"
              onClick={again}
              disabled={pending}
              className="rounded-full border border-line bg-surface px-3 py-1 font-semibold hover:border-accent disabled:opacity-50"
            >
              {pending ? "Starting…" : "Try again"}
            </button>
          ) : null}
        </div>
      ) : (
        <p id="preparation-status" role="status" className="text-sm font-medium text-good">
          ✓ All done. Learners get them once the lesson is published.
          {data.voiceOverAt ? ` The voice-over opens in ${countdown(data.voiceOverAt, now)}, after a last pause.` : ""}
        </p>
      )}
      {message ? (
        <p role="alert" className="text-sm text-bad">
          {message}
        </p>
      ) : null}

      <details className="rounded-2xl border border-line bg-surface">
        <summary className="cursor-pointer p-3 font-semibold">
          Review and edit <span className="text-sm font-normal text-muted">(optional)</span>
        </summary>
        <div className="flex flex-col gap-3 border-t border-line p-3">{review}</div>
      </details>
    </section>
  );
}
