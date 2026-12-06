"use client";

import { useSyncExternalStore } from "react";
import { Spinner } from "./editor-section";

/** A speaking task as the API reports it (ADR 0042): where it has got to, step by step. */
export type SpeakingTaskInfo = {
  phase: "WAITING" | "RETRYING" | "WORKING" | "DONE" | "FAILED";
  queuedAt: string;
  startedAt?: string | null;
  finishedAt?: string | null;
  done: number;
  total: number;
  ahead: number;
  attempt: number;
  maxAttempts: number;
  error?: string | null;
};

export type SpeakingTaskKind = "questions" | "samples" | "translate" | "voice";

/** What each task does, who does it, and roughly how long one step takes (a guess for this Mac's CPU). */
const KINDS: Record<
  SpeakingTaskKind,
  { working: string; unit: string; done: string; failed: string; model: string; stepSeconds: number; ai: boolean }
> = {
  questions: {
    working: "Writing questions",
    unit: "questions",
    done: "Questions written",
    failed: "The questions couldn't be made",
    model: "Qwen3-14B",
    stepSeconds: 20,
    ai: true,
  },
  samples: {
    working: "Writing sample answers",
    unit: "sets",
    done: "Sample answers written",
    failed: "The sample answers couldn't be made",
    model: "Qwen3-14B",
    stepSeconds: 90,
    ai: true,
  },
  translate: {
    working: "Translating the sample answers",
    unit: "answers",
    done: "Translations ready",
    failed: "The translations couldn't be made",
    model: "Qwen3-14B",
    stepSeconds: 27,
    ai: true,
  },
  voice: {
    working: "Recording the voice",
    unit: "answers",
    done: "Voice ready",
    failed: "The voice couldn't be made",
    model: "ElevenLabs",
    stepSeconds: 4,
    ai: false,
  },
};

/** A finished task's line stays this long, so the admin sees it ended. */
const SHOW_DONE_MS = 5 * 60_000;

// The time, ticking every second while a status is on screen (0 on the server).
const subscribe = (tick: () => void) => {
  const timer = setInterval(tick, 1000);
  return () => clearInterval(timer);
};
const useNow = () =>
  useSyncExternalStore(
    subscribe,
    () => Math.floor(Date.now() / 1000) * 1000,
    () => 0
  );

const time = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
};
const left = (ms: number) =>
  ms < 15_000 ? "almost done" : ms < 60_000 ? "under a minute left" : `about ${Math.round(ms / 60_000)} min left`;
const at = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/**
 * Where a speaking task has got to, so an admin knows the AI is on it: waiting in line (or while the computer cools
 * down), working step by step with a bar, the time so far and what's left, trying again, failed and why, or done.
 */
export function SpeakingTaskStatus({
  kind,
  task,
  restingUntil,
}: {
  kind: SpeakingTaskKind;
  task: SpeakingTaskInfo | null | undefined;
  /** When the worker carries on, while it rests the local AI (ADR 0028). */
  restingUntil?: string | null;
}) {
  const now = useNow();
  if (!task) return null;
  const k = KINDS[kind];
  const steps = `${task.done} of ${task.total} ${k.unit}`;

  if (task.phase === "DONE") {
    const end = task.finishedAt ? new Date(task.finishedAt).getTime() : 0;
    if (!now || !end || now - end > SHOW_DONE_MS) return null;
    const took = task.startedAt ? end - new Date(task.startedAt).getTime() : 0;
    return (
      <p role="status" className="text-sm text-good">
        ✓ {k.done} · {task.total} {k.unit}
        {took > 0 ? ` in ${time(took)}` : ""}
      </p>
    );
  }
  if (task.phase === "FAILED") {
    return (
      <p role="status" className="rounded-xl bg-bad/10 px-3 py-2 text-sm text-bad">
        ⚠ {k.failed}
        {task.error ? `: ${task.error}` : "."}{" "}
        {k.ai ? `Check ${k.model} is running, then try again.` : "Try again, or choose another voice."}
      </p>
    );
  }

  const resting = k.ai && task.phase === "WAITING" && restingUntil ? restingUntil : null;
  const working = task.phase === "WORKING";
  const since = new Date((working && task.startedAt) || task.queuedAt).getTime();
  const elapsed = now ? now - since : 0;
  const perStep = working && task.done > 0 ? elapsed / task.done : k.stepSeconds * 1000;
  const remaining = Math.max(0, perStep * task.total - (working ? elapsed : 0));
  const share = Math.min(0.97, task.done / Math.max(1, task.total));

  const label = working
    ? `${k.working} with ${k.model}…`
    : task.phase === "RETRYING"
      ? `Trying again (attempt ${task.attempt + 1} of ${task.maxAttempts})…`
      : resting
        ? `Waiting while the computer cools down · carries on at ${at(resting)}`
        : task.ahead > 0
          ? `In line: ${task.ahead} job${task.ahead === 1 ? "" : "s"} ahead of it`
          : "Starting…";

  return (
    <div role="status" className="flex flex-col gap-1.5 rounded-xl border border-line bg-surface px-3 py-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
        {working ? <Spinner className="size-4" /> : <span aria-hidden="true">{resting ? "⏸" : "⏳"}</span>}
        <span>{label}</span>
        {now ? (
          <span className="ml-auto tabular-nums text-xs text-muted">
            {working ? `${steps} · ${time(elapsed)} so far · ${left(remaining)}` : `waiting ${time(elapsed)}`}
          </span>
        ) : null}
      </div>
      <div className="relative h-1.5 overflow-hidden rounded-full bg-line/70" aria-hidden="true">
        {working && task.done > 0 ? (
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-accent transition-[width] duration-700"
            style={{ width: `${Math.max(4, share * 100)}%` }}
          />
        ) : working ? (
          <div className="vocab-progress absolute inset-y-0 w-1/3 rounded-full bg-accent" />
        ) : (
          <div className="absolute inset-y-0 left-0 w-full animate-pulse rounded-full bg-line motion-reduce:animate-none" />
        )}
      </div>
      {task.phase === "RETRYING" && task.error ? <p className="text-xs text-muted">Last try: {task.error}</p> : null}
    </div>
  );
}
