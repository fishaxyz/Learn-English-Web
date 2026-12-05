"use client";

import type { PreparationFieldsFragment } from "@english/graphql";
import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import * as actions from "../app/(editor)/lessons/[id]/actions";
import { Spinner } from "./editor-section";
import { languageName } from "./translation-choice";

type Preparation = PreparationFieldsFragment;

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "2:41" until then (never below 0:00). */
export function countdown(until: string | null | undefined, now: number) {
  const left = until ? Math.max(0, Math.ceil((new Date(until).getTime() - now) / 1000)) : 0;
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}

/** One row per step, in the order they're made; a language's chunks and their links are one row. */
type RowSpec = {
  key: string;
  title: string;
  gives: string;
  done: number;
  of: number;
  note?: string | null;
  /** Which of the API's steps this row is. */
  is: (step: Preparation["step"], locale: string | null | undefined) => boolean;
};

function rowsOf(data: Preparation): RowSpec[] {
  return [
    ...data.languages.map((l) => ({
      key: `translate-${l.locale}`,
      title: `${languageName(l.locale)} translation`,
      gives: "Learners can show each sentence's translation.",
      done: l.translated,
      of: data.sentences,
      is: (step: Preparation["step"], locale: string | null | undefined) => step === "TRANSLATE" && locale === l.locale,
    })),
    {
      key: "analysis",
      title: "Grammar colours (Analysis Mode)",
      gives: "Each sentence's Subject, Verb, Object, Complement and Adverbial in colour.",
      done: data.analysed,
      of: data.sentences,
      note: data.unsure ? `${plural(data.unsure, "sentence")} worth a look` : null,
      is: (step) => step === "ANALYSIS",
    },
    ...data.languages.map((l) => ({
      key: `chunks-${l.locale}`,
      title: `${languageName(l.locale)} chunk-by-chunk translation`,
      gives: "Each coloured part with its own translation, built on the translation and the grammar colours.",
      done: l.chunked,
      of: l.chunkable,
      note: l.unsure ? `${plural(l.unsure, "chunk")} worth a look` : null,
      is: (step: Preparation["step"], locale: string | null | undefined) =>
        (step === "ALIGN" || step === "CHUNKS" || step === "LINKS") && locale === l.locale,
    })),
  ];
}

type RowState = "done" | "making" | "waiting" | "next" | "idle";

/** Where the work stands, for the status lines here and in the Publish step. */
function standing(data: Preparation) {
  const rows = rowsOf(data);
  const current = data.working ? rows.findIndex((r) => r.is(data.step, data.stepLocale)) : -1;
  const missing =
    data.sentences > 0 &&
    (data.analysed < data.sentences ||
      data.languages.some((l) => l.translated < data.sentences || l.chunked < l.chunkable));
  const aiDown = data.languages.some((l) => l.usedLanguageModel === false);
  return { rows, current, missing, aiDown };
}

function Row({ n, spec, state, startsIn }: { n: number; spec: RowSpec; state: RowState; startsIn: string }) {
  const complete = state === "done" || (state === "idle" && spec.of > 0 && spec.done >= spec.of);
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
          <span className="font-semibold">{spec.title}</span>
          <span className="text-sm text-muted">
            {spec.of ? `${spec.done} of ${plural(spec.of, "sentence")}` : "—"}
            {spec.note ? ` · ${spec.note}` : ""}
          </span>
        </span>
        <span className="text-sm text-muted">{spec.gives}</span>
        {label ? <span className="text-sm font-medium text-accent">{label}</span> : null}
      </span>
      {state === "making" ? <Spinner className="mt-1 size-4 shrink-0 text-accent" /> : null}
    </li>
  );
}

/** A clock for the countdowns, ticking while something waits. */
function useNow(ticking: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [ticking]);
  return now;
}

/**
 * How far the translation and grammar have got (ADR 0032–0035): made automatically from the saved script once Apply
 * is pressed, in the Script step, one step at a time with a pause after each, and approved as they come. Shows each step, offers Try
 * again when the local AI was down, and keeps the panels for reviewing and editing under "Review and edit".
 * Publishing waits while they're being made; the voice-over, until after a last pause.
 */
export function PreparationPanel({
  resourceId,
  localizationId,
  lockVersion,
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

  const refresh = useCallback(async () => {
    const r = await actions.draftPreparation(resourceId);
    if (r.ok) onData(r.preparation);
  }, [resourceId, onData]);

  // Each saved version of the draft (a new script or language choice starts the work): load where it stands.
  useEffect(() => {
    void refresh();
  }, [lockVersion, refresh]);

  // When the work finishes, the review panels below load what was made.
  const wasWorking = useRef(data.working);
  useEffect(() => {
    if (wasWorking.current && !data.working) onFinished();
    wasWorking.current = data.working;
  }, [data.working, onFinished]);

  // While anything is being made or waiting out a pause, look again every few seconds.
  const waiting = data.working || !!data.voiceOverAt;
  useEffect(() => {
    if (!waiting) return;
    const look = setInterval(() => void refresh(), 4000);
    return () => clearInterval(look);
  }, [waiting, refresh]);
  const now = useNow(waiting);

  const { rows, current, missing, aiDown } = standing(data);
  const stateOf = (i: number): RowState =>
    current < 0 ? "idle" : i < current ? "done" : i > current ? "next" : data.startsAt ? "waiting" : "making";
  const startsIn = countdown(data.startsAt, now);

  function again() {
    start(async () => {
      const r = await actions.prepareAgain(localizationId);
      setMessage(r.ok ? null : r.message);
      await refresh();
    });
  }

  return (
    <div id="translation-grammar" className="flex flex-col gap-3">
      <ol className="flex flex-col gap-2" aria-label="Translation and grammar, step by step">
        {rows.map((spec, i) => (
          <Row key={spec.key} n={i + 1} spec={spec} state={stateOf(i)} startsIn={startsIn} />
        ))}
      </ol>

      {data.working ? (
        <p id="preparation-status" role="status" className="flex items-center gap-2 text-sm font-medium">
          <Spinner className="size-4 text-accent" />
          {data.startsAt
            ? `Step ${current + 1} of ${rows.length} starts in ${startsIn}: a pause between steps to rest the computer.`
            : `Step ${current + 1} of ${rows.length} is being made, one step at a time.`}{" "}
          Publishing waits until all are done.
        </p>
      ) : !data.sentences ? (
        <p className="text-sm text-muted">Write and save the script: they&apos;re made from it.</p>
      ) : !data.started ? (
        <p id="preparation-status" role="status" className="text-sm text-muted">
          Not made yet: choose the languages and press Apply.
        </p>
      ) : missing ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-sun/50 p-3 text-sm text-on-pastel">
          <span id="preparation-status" role="status" className="flex-1">
            {aiDown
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
    </div>
  );
}

/** The Publish step's line about it: publishing waits while it's being made (ADR 0034: it's made in Step 1). */
export function PreparationStatus({ data, onOpen }: { data: Preparation; onOpen: () => void }) {
  const waiting = data.working || !!data.voiceOverAt;
  const now = useNow(waiting);
  const { rows, current, missing } = standing(data);
  const text = data.working
    ? data.startsAt
      ? `Step ${current + 1} of ${rows.length} starts in ${countdown(data.startsAt, now)} (a pause to rest the computer). Publishing waits until all are done.`
      : `Step ${current + 1} of ${rows.length} is being made. Publishing waits until all are done.`
    : !data.sentences
      ? "Made from the saved script."
      : !data.started
        ? "Not made yet: press Apply in the Script step's Translation section (or publish without them)."
        : missing
          ? "Some sentences couldn't be done: see the Script step to try again, or publish without them."
          : "✓ All done.";
  return (
    <section
      id="translation-grammar-publish"
      aria-labelledby="translation-grammar-publish-title"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-line bg-paper p-4"
    >
      <h3 id="translation-grammar-publish-title" className="font-semibold">
        Translation &amp; grammar
      </h3>
      <p
        id="publish-preparation-status"
        role="status"
        className={`flex flex-1 items-center gap-2 text-sm ${!data.working && !missing && data.started ? "text-good" : ""}`}
      >
        {data.working ? <Spinner className="size-4 text-accent" /> : null}
        {text}
      </p>
      <button type="button" onClick={onOpen} className="text-sm font-semibold text-accent hover:underline">
        See them in the Script step
      </button>
    </section>
  );
}
