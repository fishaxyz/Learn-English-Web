"use client";

import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import {
  downloadLocalModel,
  loadLocalAi,
  type LocalAi,
  type Result,
  switchLocalModel,
} from "../app/(editor)/local-ai/actions";
import { Spinner } from "./editor-section";

type Slot = LocalAi["slots"][number];
type Model = LocalAi["models"][number];

/** What each place is for: the apps look for a model at these ports (ADR 0007, 0038, 0041, 0042). */
const PLACES: Record<Slot["id"], { title: string; uses: string[] }> = {
  MAIN: {
    title: "Main model",
    uses: [
      "Speaking: questions, sample answers, translations",
      "Writing: check, review, rewrites, hints, questions",
      "Vocabulary suggestions, the dictionary, Auto Create Lesson",
    ],
  },
  SMALL: {
    title: "Small model",
    uses: [
      "Speaking: Build your answer",
      "Writing: correcting sentences",
      "Chunk-by-chunk translations and chunk links",
    ],
  },
};

/** About how long each model takes to load on this Mac's CPU. */
const LOAD_SECONDS: Record<string, number> = { "qwen3-14b": 25, "qwen3-4b-2507": 10, "qwen3-4b": 10 };

// The time, ticking every second while the page is open (0 on the server).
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
const clock = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

const busy = (ai: LocalAi) =>
  ai.slots.some((s) => s.state === "STARTING" || s.state === "STOPPING") ||
  ai.models.some((m) => m.downloading != null);

/**
 * Local AI models (ADR 0043): for each place (main, port 8400; small, port 8401), what runs there and how it's
 * doing, and every listed model with "Use here", plus "Turn off". It asks again every 2 seconds while something
 * loads or downloads, otherwise every 10.
 */
export function LocalAiPanel({ siteId, initial }: { siteId: string; initial: Result<LocalAi> }) {
  const [result, setResult] = useState(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ai = result.ok ? result.value : null;
  const fast = ai ? busy(ai) : false;

  useEffect(() => {
    const timer = setInterval(
      async () => {
        setResult(await loadLocalAi(siteId));
      },
      fast ? 2000 : 10_000
    );
    return () => clearInterval(timer);
  }, [siteId, fast]);

  const run = (action: () => Promise<Result<LocalAi>>) =>
    start(async () => {
      setProblem(null);
      const next = await action();
      if (next.ok) setResult(next);
      else setProblem(next.message);
    });

  if (!ai) {
    return (
      <div role="alert" className="flex max-w-3xl flex-col gap-3 rounded-2xl border border-line bg-surface p-5">
        <p className="font-bold">The switcher isn&apos;t answering.</p>
        <p className="text-muted">{result.ok ? "" : result.message}</p>
        <p>
          In Terminal, in the project folder, run <code className="rounded bg-paper px-1.5 py-0.5">pnpm ai</code> and
          leave it open. It starts the models you chose last time.
        </p>
        <button
          type="button"
          disabled={pending}
          onClick={() => run(() => loadLocalAi(siteId))}
          className="self-start rounded-full border border-line px-4 py-1.5 text-sm font-semibold hover:border-accent hover:text-accent disabled:opacity-60"
        >
          {pending ? "Checking…" : "Check again"}
        </button>
      </div>
    );
  }

  const byId = new Map(ai.models.map((m) => [m.id, m]));
  const inUse = ai.slots.reduce(
    (sum, s) => sum + (s.state !== "OFF" && s.model ? (byId.get(s.model)?.memoryGb ?? 0) : 0),
    0
  );

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted">
        This Mac: {ai.memoryGb} GB memory, about {inUse.toFixed(1)} GB used by the models (Docker takes about 6 GB more)
        · {ai.freeDiskGb} GB free on the disk
      </p>
      {problem ? (
        <p role="alert" className="rounded-xl bg-bad-soft px-3 py-2 text-sm text-bad">
          {problem}
        </p>
      ) : null}
      <div className="grid gap-5 xl:grid-cols-2">
        {ai.slots.map((slot) => (
          <Place
            key={slot.id}
            slot={slot}
            models={ai.models}
            pending={pending}
            onUse={(model) => run(() => switchLocalModel(siteId, slot.id, model))}
            onDownload={(model) => run(() => downloadLocalModel(siteId, model))}
          />
        ))}
      </div>
      <p className="max-w-3xl text-sm text-muted">
        Switching stops the model that was there: an AI task it was doing fails and is tried again later. The choice is
        kept: next time <code className="rounded bg-paper px-1 py-0.5">pnpm ai</code> starts the same models. Logs are
        in <code className="rounded bg-paper px-1 py-0.5">~/.english-ai/logs</code>.
      </p>
    </div>
  );
}

function Place({
  slot,
  models,
  pending,
  onUse,
  onDownload,
}: {
  slot: Slot;
  models: Model[];
  pending: boolean;
  onUse: (model: string | null) => void;
  onDownload: (model: string) => void;
}) {
  const place = PLACES[slot.id];
  const running = models.find((m) => m.id === slot.model);
  return (
    <section
      aria-labelledby={`place-${slot.id}`}
      className="flex flex-col gap-4 rounded-3xl border border-line/70 bg-surface p-5 shadow-soft"
    >
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex flex-col">
          <h2 id={`place-${slot.id}`} className="text-xl font-extrabold">
            {place.title} <span className="text-sm font-semibold text-muted">· port {slot.port}</span>
          </h2>
          <p className="font-semibold">
            {slot.state === "OFF" ? "Nothing running" : (running?.name ?? "A model started by hand")}
          </p>
        </div>
        <div className="ml-auto">
          <StateBadge slot={slot} />
        </div>
      </div>
      <ul className="list-disc pl-5 text-sm text-muted">
        {place.uses.map((u) => (
          <li key={u}>{u}</li>
        ))}
      </ul>
      {slot.state === "FAILED" && slot.error ? (
        <pre className="max-h-40 overflow-auto rounded-xl bg-bad-soft p-3 text-xs whitespace-pre-wrap text-bad">
          {slot.error}
        </pre>
      ) : null}
      {slot.external ? (
        <p className="text-sm text-muted">
          Started by hand in Terminal. Choosing another model here stops it and starts the new one.
        </p>
      ) : null}
      <ul className="flex flex-col gap-2">
        {models.map((m) => (
          <ModelRow
            key={m.id}
            model={m}
            current={
              m.id !== slot.model
                ? null
                : slot.state === "READY"
                  ? "in-use"
                  : slot.state === "STARTING" || slot.state === "STOPPING"
                    ? "loading"
                    : null
            }
            pending={pending}
            onUse={() => onUse(m.id)}
            onDownload={() => onDownload(m.id)}
          />
        ))}
      </ul>
      <button
        type="button"
        disabled={pending || slot.state === "OFF"}
        onClick={() => onUse(null)}
        className="self-start rounded-full border border-line px-4 py-1.5 text-sm font-semibold hover:border-bad hover:text-bad disabled:opacity-50 disabled:hover:border-line disabled:hover:text-inherit"
      >
        Turn off
      </button>
    </section>
  );
}

function StateBadge({ slot }: { slot: Slot }) {
  const now = useNow();
  const since = new Date(slot.since).getTime();
  const base = "flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-bold";
  switch (slot.state) {
    case "READY":
      return <span className={`${base} bg-good-soft text-good`}>● Ready</span>;
    case "OFF":
      return <span className={`${base} bg-paper text-muted`}>○ Off</span>;
    case "FAILED":
      return <span className={`${base} bg-bad-soft text-bad`}>⚠ Failed</span>;
    default: {
      const expected = slot.state === "STARTING" && slot.model ? LOAD_SECONDS[slot.model] : undefined;
      return (
        <span role="status" className={`${base} bg-tag-amber-soft text-tag-amber`}>
          <Spinner className="size-3.5" />
          {slot.state === "STARTING" ? "Loading" : "Stopping"}
          {now ? ` ${clock(now - since)}` : ""}
          {expected ? <span className="font-medium"> · about {expected} s</span> : null}
        </span>
      );
    }
  }
}

function ModelRow({
  model,
  current,
  pending,
  onUse,
  onDownload,
}: {
  model: Model;
  /** This place's model: running, or on its way. */
  current: "in-use" | "loading" | null;
  pending: boolean;
  onUse: () => void;
  onDownload: () => void;
}) {
  const downloading = model.downloading != null;
  return (
    <li
      aria-current={current === "in-use" ? "true" : undefined}
      className="flex flex-wrap items-center gap-3 rounded-2xl border border-line p-3 aria-[current=true]:border-accent aria-[current=true]:bg-accent-soft"
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <p className="font-bold">
          {model.name}{" "}
          <span className="text-xs font-semibold text-muted">
            · {model.sizeGb} GB file · about {model.memoryGb} GB memory
          </span>
        </p>
        <p className="text-sm text-muted">{model.note}</p>
        {model.downloadError ? <p className="text-sm text-bad">{model.downloadError}</p> : null}
        {downloading ? (
          <div className="mt-2 flex items-center gap-2 text-sm">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-line/70">
              <div
                className="h-full rounded-full bg-accent transition-[width]"
                style={{ width: `${Math.round((model.downloading ?? 0) * 100)}%` }}
              />
            </div>
            <span className="tabular-nums">{Math.round((model.downloading ?? 0) * 100)}%</span>
          </div>
        ) : null}
      </div>
      {current === "in-use" ? (
        <span className="rounded-full bg-accent px-3 py-1 text-sm font-bold text-on-accent">In use</span>
      ) : current === "loading" ? (
        <span className="flex items-center gap-1.5 rounded-full bg-tag-amber-soft px-3 py-1 text-sm font-bold text-tag-amber">
          <Spinner className="size-3.5" />
          Loading…
        </span>
      ) : !model.downloaded ? (
        <button
          type="button"
          disabled={pending || downloading}
          onClick={onDownload}
          className="rounded-full border border-line px-4 py-1.5 text-sm font-semibold hover:border-accent hover:text-accent disabled:opacity-60"
        >
          {downloading ? "Downloading…" : `Download (${model.sizeGb} GB)`}
        </button>
      ) : (
        <button
          type="button"
          disabled={pending}
          onClick={onUse}
          className="rounded-full bg-gradient-to-br from-accent to-accent-strong px-4 py-1.5 text-sm font-bold text-on-accent shadow-button disabled:opacity-60"
        >
          Use here
        </button>
      )}
    </li>
  );
}
