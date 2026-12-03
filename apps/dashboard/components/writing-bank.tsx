"use client";

import type { CefrLevel, WritingBatchAction, WritingQuestionStatus } from "@english/graphql";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import * as actions from "../app/(editor)/writing-bank/actions";
import type { BankOverview } from "../app/(editor)/writing-bank/actions";
import { Working } from "./working";

export const BANK_LEVELS = ["A2", "B1", "B2", "C1"] as const satisfies readonly CefrLevel[];
const STATUSES: { status: WritingQuestionStatus; label: string }[] = [
  { status: "DRAFT", label: "To check" },
  { status: "APPROVED", label: "Approved" },
  { status: "ARCHIVED", label: "Archived" },
];
export const LANGUAGE_NAMES: Record<string, string> = { vi: "Vietnamese", fr: "French", de: "German" };

const pill =
  "rounded-full border border-line bg-surface px-4 py-1.5 text-sm font-semibold hover:border-accent aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-on-accent aria-selected:border-accent aria-selected:bg-accent aria-selected:text-on-accent aria-checked:border-accent aria-checked:bg-accent aria-checked:text-on-accent";
const select = "rounded-xl border border-line bg-paper px-3 py-1.5 disabled:opacity-50";
const small = "rounded-full border border-line px-3 py-1 text-xs font-semibold hover:border-accent disabled:opacity-40";
const primary =
  "rounded-full bg-accent px-5 py-2 font-semibold text-on-accent hover:bg-accent-strong disabled:opacity-50";

export type AutoOptionsValue = { hintLocales: string[]; samples: boolean; approve: boolean };
const NO_AUTO: AutoOptionsValue = { hintLocales: [], samples: false, approve: false };
const AUTO_KEY = "learn-english-web:writing-bank-auto";

const autoListeners = new Set<() => void>();
// The options this page has now: kept here too, so they work where the browser keeps nothing.
let currentAuto = "";
const readAuto = () => {
  try {
    return window.localStorage.getItem(AUTO_KEY) ?? currentAuto;
  } catch {
    return currentAuto;
  }
};
const subscribeAuto = (listener: () => void) => {
  autoListeners.add(listener);
  return () => autoListeners.delete(listener);
};

function parseAuto(raw: string): AutoOptionsValue {
  try {
    const stored = JSON.parse(raw) as Partial<AutoOptionsValue> | null;
    if (!stored || !Array.isArray(stored.hintLocales)) return NO_AUTO;
    return {
      hintLocales: stored.hintLocales.filter((l) => l in LANGUAGE_NAMES),
      samples: Boolean(stored.samples),
      approve: Boolean(stored.approve),
    };
  } catch {
    return NO_AUTO;
  }
}

/** The admin's last auto options, remembered in this browser only (a convenience; the API keeps nothing of it). */
function useAutoOptions(): [AutoOptionsValue, (next: AutoOptionsValue) => void] {
  const raw = useSyncExternalStore(subscribeAuto, readAuto, () => "");
  const value = useMemo(() => parseAuto(raw), [raw]);
  const save = (next: AutoOptionsValue) => {
    currentAuto = JSON.stringify(next);
    try {
      window.localStorage.setItem(AUTO_KEY, currentAuto);
    } catch {
      // can't be remembered here
    }
    autoListeners.forEach((l) => l());
  };
  return [value, save];
}

export function autoSummary(auto: AutoOptionsValue): string {
  const parts = [
    ...(auto.hintLocales.length ? [`hints in ${auto.hintLocales.map((l) => LANGUAGE_NAMES[l] ?? l).join(", ")}`] : []),
    ...(auto.samples ? ["sample answers"] : []),
  ];
  return `${parts.join(" and ")}${auto.approve ? ", approved automatically" : ", for you to check"}`;
}

/** What to make for each new question once it's approved: hint languages, sample answers, and approve them too. */
function AutoOptions({ value, onChange }: { value: AutoOptionsValue; onChange: (v: AutoOptionsValue) => void }) {
  const any = value.hintLocales.length > 0 || value.samples;
  const toggle = (locale: string) =>
    onChange({
      ...value,
      hintLocales: value.hintLocales.includes(locale)
        ? value.hintLocales.filter((l) => l !== locale)
        : [...value.hintLocales, locale],
    });
  return (
    <fieldset className="flex basis-full flex-col gap-2 rounded-2xl border border-line p-3 text-sm">
      <legend className="px-1 font-semibold">When I approve a question, also make</legend>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="text-muted">Hints in</span>
        {Object.entries(LANGUAGE_NAMES).map(([locale, name]) => (
          <label key={locale} className="flex items-center gap-1.5">
            <input type="checkbox" checked={value.hintLocales.includes(locale)} onChange={() => toggle(locale)} />
            {name}
          </label>
        ))}
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={value.samples}
            onChange={(e) => onChange({ ...value, samples: e.target.checked })}
          />
          Sample answers
        </label>
      </div>
      <label className={`flex items-center gap-1.5 ${any ? "" : "opacity-50"}`}>
        <input
          type="checkbox"
          disabled={!any}
          checked={any && value.approve}
          onChange={(e) => onChange({ ...value, approve: e.target.checked })}
        />
        Approve them automatically (no check; you can still edit them later)
      </label>
      <p className="text-xs text-muted">
        They&apos;re made only when you approve each question, so rejected ones cost no AI time. About a minute per
        language and a minute for sample answers on this computer.
      </p>
    </fieldset>
  );
}

const noSubscribe = () => () => {};

/** A time in the viewer's own clock, written in the browser only (the server's clock may be another time zone). */
function LocalTime({ iso }: { iso: string }) {
  const text = useSyncExternalStore(
    noSubscribe,
    () => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    () => ""
  );
  return <time dateTime={iso}>{text}</time>;
}

/**
 * While the worker rests the local AI so the computer can cool down (ADR 0028): what's queued carries on by itself
 * at the time shown.
 */
export function CoolingDown({ until }: { until: string | null }) {
  if (!until) return null;
  return (
    <p role="status" className="rounded-2xl bg-pastel-sky/60 px-4 py-3 text-sm text-pastel-sky-ink">
      <span className="font-bold">⏸ The local AI is resting so your computer can cool down.</span> What&apos;s waiting
      carries on by itself at <LocalTime iso={until} />. You can leave this page.
    </p>
  );
}

/** The question already in the level that this one looks like, for the admin to judge. */
export function LooksLike({ similar }: { similar: { id: string; text: string; status: string; similarity: number } }) {
  const status = { DRAFT: "to check", APPROVED: "approved", ARCHIVED: "archived" }[similar.status] ?? similar.status;
  return (
    <span data-testid="looks-like" className="mt-1 block text-xs font-semibold text-pastel-butter-ink">
      ⚠️ Looks like “{similar.text}” ({status}, {Math.round(similar.similarity * 100)}% similar)
    </span>
  );
}

/**
 * The Writing Bank's list (ADR 0027): ask the local AI for questions at a level, then check the drafts: approve,
 * edit or reject each. Approved questions open on their own page, for hints and sample answers.
 */
/**
 * The list's filters, each a tick box with its choice: a level (All by default); on the Approved tab, questions
 * with no hints in a language (Vietnamese by default; it's also the language "Make hints" makes), and with no samples.
 */
type View = {
  status: WritingQuestionStatus;
  levelOn: boolean;
  level: CefrLevel | "ALL";
  hintsOn: boolean;
  hintLocale: string;
  samplesOn: boolean;
};

const levelOf = (v: View): CefrLevel | null => (v.levelOn && v.level !== "ALL" ? v.level : null);

type BatchAction = WritingBatchAction;

/** The batch actions each tab offers, with what to say when they're done. */
const BATCH: Record<WritingQuestionStatus, { action: BatchAction; label: string; done: string; danger?: boolean }[]> = {
  DRAFT: [
    { action: "APPROVE", label: "Approve", done: "approved" },
    { action: "DELETE", label: "Reject", done: "rejected", danger: true },
  ],
  // Approved questions: just fill in what's missing (made in a batch, they're approved automatically).
  APPROVED: [
    { action: "MAKE_HINTS", label: "✨ Make hints", done: "getting hints (approved automatically)" },
    { action: "MAKE_SAMPLES", label: "✨ Make samples", done: "getting sample answers (approved automatically)" },
  ],
  ARCHIVED: [
    { action: "APPROVE", label: "Restore", done: "restored" },
    { action: "DELETE", label: "Delete", done: "deleted", danger: true },
  ],
};

const SKIPPED: Partial<Record<BatchAction, string>> = {
  MAKE_HINTS: "they already have those hints, or are getting some",
  MAKE_SAMPLES: "they already have sample answers, or are getting some",
};

/**
 * The Writing Bank's list (ADR 0027): ask the local AI for questions at a level, then check the drafts: approve,
 * edit or reject each, or tick several and act on them at once. Approved questions can be filtered by what they're
 * missing (hints in the ticked languages, sample answers), and those made for many at once.
 */
export function WritingBankAdmin({ siteId, initial }: { siteId: string; initial: BankOverview }) {
  const [data, setData] = useState(initial);
  const [view, setView] = useState<View>({
    status: "DRAFT",
    levelOn: false,
    level: "ALL",
    hintsOn: false,
    hintLocale: "vi",
    samplesOn: false,
  });
  const [makeLevel, setMakeLevel] = useState<CefrLevel>("B1");
  const [howMany, setHowMany] = useState(5);
  const [topic, setTopic] = useState("");
  const [auto, setAuto] = useAutoOptions();
  const [message, setMessage] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();
  const wasWorking = useRef(initial.state === "WORKING");

  const refresh = useCallback(
    async (v: View = view) => {
      const r = await actions.writingBank(siteId, {
        level: levelOf(v),
        status: v.status,
        noHintsIn: v.status === "APPROVED" && v.hintsOn ? [v.hintLocale] : [],
        noSamples: v.status === "APPROVED" && v.samplesOn,
      });
      if (r.ok) {
        setData(r.value);
        // Ticks stay only on questions still shown.
        setSelected((old) => new Set(r.value.questions.filter((q) => old.has(q.id)).map((q) => q.id)));
      } else setMessage({ tone: "bad", text: r.message });
    },
    [siteId, view]
  );

  // While the AI is writing questions, check every few seconds; when it's done, show the new drafts.
  useEffect(() => {
    if (data.state !== "WORKING") {
      if (wasWorking.current && data.state === "DONE") {
        wasWorking.current = false;
        const next = { ...view, status: "DRAFT" as const };
        setView(next);
        void refresh(next);
        setMessage({ tone: "good", text: "New questions are ready to check." });
      }
      return;
    }
    wasWorking.current = true;
    const timer = setInterval(() => void refresh(), 4000);
    return () => clearInterval(timer);
  }, [data.state, refresh, view]);

  // While hints or samples are being made for questions shown, keep their rows up to date.
  const anyWorking = data.questions.some((q) => q.working);
  useEffect(() => {
    if (!anyWorking || data.state === "WORKING") return;
    const timer = setInterval(() => void refresh(), 4000);
    return () => clearInterval(timer);
  }, [anyWorking, data.state, refresh]);

  const countOf = (st: WritingQuestionStatus, lvl: CefrLevel | null = levelOf(view)) =>
    data.counts.filter((c) => c.status === st && (!lvl || c.level === lvl)).reduce((n, c) => n + c.count, 0);

  function show(change: Partial<View>) {
    const next = { ...view, ...change };
    setView(next);
    setEditing(null);
    if (change.status && change.status !== view.status) setSelected(new Set());
    start(() => refresh(next));
  }

  function generate() {
    setMessage(null);
    start(async () => {
      const r = await actions.generateQuestions(siteId, makeLevel, howMany, topic.trim(), auto);
      if (!r.ok) setMessage({ tone: "bad", text: r.message });
      await refresh();
    });
  }

  function act(run: () => Promise<{ ok: boolean; message?: string }>, done: string) {
    setMessage(null);
    start(async () => {
      const r = await run();
      setMessage(r.ok ? { tone: "good", text: done } : { tone: "bad", text: r.message ?? "Something went wrong." });
      if (r.ok) setEditing(null);
      await refresh();
    });
  }

  function runBatch(b: (typeof BATCH)[WritingQuestionStatus][number]) {
    const ids = [...selected];
    if (b.action === "DELETE" && !window.confirm(`${b.label} ${ids.length} question(s) for good?`)) return;
    setMessage(null);
    start(async () => {
      const r = await actions.batchQuestions(
        siteId,
        ids,
        b.action,
        b.action.endsWith("HINTS") ? [view.hintLocale] : null
      );
      if (!r.ok) {
        setMessage({ tone: "bad", text: r.message });
        return;
      }
      const { changed, skipped } = r.value;
      const why = skipped && SKIPPED[b.action] ? ` (${SKIPPED[b.action]})` : "";
      setMessage({
        tone: changed ? "good" : "bad",
        text: `${changed} question${changed === 1 ? "" : "s"} ${b.done}${skipped ? `; ${skipped} skipped${why}` : ""}.`,
      });
      setSelected(new Set());
      await refresh();
    });
  }

  const shown = data.questions;
  const allTicked = shown.length > 0 && shown.every((q) => selected.has(q.id));
  const tick = (id: string) =>
    setSelected((old) => {
      const next = new Set(old);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const hintSummary = (q: (typeof shown)[number]) => {
    const names = (ls: readonly string[]) => ls.map((l) => LANGUAGE_NAMES[l] ?? l).join(", ");
    const parts = [
      ...(q.hintLocales.length ? [`${names(q.hintLocales)} ✓`] : []),
      ...(q.draftHintLocales.length ? [`${names(q.draftHintLocales)} to check`] : []),
    ];
    return parts.length ? parts.join(" · ") : "none";
  };

  return (
    <div className="flex flex-col gap-6">
      <CoolingDown until={data.restingUntil ?? null} />
      <section
        aria-label="Make questions"
        className="flex flex-col gap-4 rounded-3xl border border-line bg-surface p-5 shadow-soft"
      >
        <h2 className="text-lg font-extrabold">✨ Make new questions with the local AI</h2>
        {data.state === "WORKING" ? (
          <Working
            label="The local AI is writing questions…"
            note="A few seconds a question on this computer. You can leave this page: the drafts will be waiting here."
            rows={2}
          />
        ) : (
          <div className="flex flex-wrap items-end gap-4">
            <div role="radiogroup" aria-label="Level for new questions" className="flex flex-wrap gap-1.5">
              {BANK_LEVELS.map((l) => (
                <button
                  key={l}
                  type="button"
                  role="radio"
                  aria-checked={makeLevel === l}
                  onClick={() => setMakeLevel(l)}
                  className={pill}
                >
                  {l}
                </button>
              ))}
            </div>
            <label className="flex flex-col gap-1 text-sm font-medium">
              How many
              <input
                type="number"
                min={1}
                max={10}
                value={howMany}
                onChange={(e) => setHowMany(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
                className="w-20 rounded-xl border border-line bg-paper px-3 py-2"
              />
            </label>
            <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm font-medium">
              Topic (optional)
              <input
                value={topic}
                maxLength={60}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="Any topic, e.g. travel"
                className="rounded-xl border border-line bg-paper px-3 py-2"
              />
            </label>
            <button type="button" onClick={generate} disabled={pending} className={primary}>
              Make questions
            </button>
            <AutoOptions value={auto} onChange={setAuto} />
          </div>
        )}
        {data.error ? <p className="text-sm text-bad">{data.error}</p> : null}
      </section>

      <div className="flex flex-col gap-3">
        <div role="tablist" aria-label="Status" className="flex flex-wrap gap-1.5">
          {STATUSES.map((s) => (
            <button
              key={s.status}
              type="button"
              role="tab"
              aria-selected={view.status === s.status}
              onClick={() => show({ status: s.status })}
              className={pill}
            >
              {s.label} · {countOf(s.status)}
            </button>
          ))}
        </div>
        <div
          role="group"
          aria-label="Filters"
          className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl border border-line bg-surface p-3 text-sm shadow-soft"
        >
          <span className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 font-semibold">
              <input type="checkbox" checked={view.levelOn} onChange={(e) => show({ levelOn: e.target.checked })} />
              Level
            </label>
            <select
              aria-label="Which level"
              value={view.level}
              disabled={!view.levelOn}
              onChange={(e) => show({ level: e.target.value as View["level"] })}
              className={select}
            >
              <option value="ALL">All</option>
              {BANK_LEVELS.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </span>
          {view.status === "APPROVED" ? (
            <>
              <span className="flex items-center gap-2">
                <label className="flex items-center gap-1.5 font-semibold">
                  <input type="checkbox" checked={view.hintsOn} onChange={(e) => show({ hintsOn: e.target.checked })} />
                  No hints in
                </label>
                <select
                  aria-label="Which hint language"
                  value={view.hintLocale}
                  onChange={(e) => show({ hintLocale: e.target.value })}
                  className={select}
                >
                  {(["vi", "fr", "de"] as const).map((l) => (
                    <option key={l} value={l}>
                      {LANGUAGE_NAMES[l]} ({data.missing[l]} missing)
                    </option>
                  ))}
                </select>
              </span>
              <label className="flex items-center gap-1.5 font-semibold">
                <input
                  type="checkbox"
                  checked={view.samplesOn}
                  onChange={(e) => show({ samplesOn: e.target.checked })}
                />
                No samples <span className="font-normal text-muted">({data.missing.samples} missing)</span>
              </label>
            </>
          ) : null}
        </div>
      </div>

      {message ? (
        <p role="status" className={`text-sm ${message.tone === "bad" ? "text-bad" : "text-good"}`}>
          {message.text}
        </p>
      ) : null}

      {shown.length ? (
        <div
          role="toolbar"
          aria-label="Batch actions"
          className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface/95 p-3 shadow-soft backdrop-blur"
        >
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              checked={allTicked}
              onChange={() => setSelected(allTicked ? new Set() : new Set(shown.map((q) => q.id)))}
            />
            Select all shown
          </label>
          <span className="text-sm text-muted">{selected.size} chosen</span>
          <span className="flex basis-full flex-wrap gap-1.5 lg:ml-auto lg:basis-auto">
            {BATCH[view.status].map((b) => (
              <button
                key={b.action}
                type="button"
                disabled={pending || !selected.size}
                onClick={() => runBatch(b)}
                className={`${small} ${b.danger ? "hover:border-bad hover:text-bad" : ""}`}
              >
                {/* Hints are made in the language chosen under "No hints in". */}
                {b.action === "MAKE_HINTS" ? `✨ Make ${LANGUAGE_NAMES[view.hintLocale]} hints` : b.label}
              </button>
            ))}
          </span>
        </div>
      ) : null}

      {shown.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line p-10 text-center text-muted">
          {view.status === "DRAFT"
            ? "Nothing to check. Make some questions above."
            : view.status === "APPROVED"
              ? view.hintsOn || view.samplesOn
                ? "Nothing here: every approved question shown has them."
                : "No approved questions yet."
              : "Nothing archived."}
        </p>
      ) : (
        <ul aria-label="Questions" className="flex flex-col gap-2">
          {shown.map((q) => (
            <li
              key={q.id}
              className={`flex flex-wrap items-center gap-3 rounded-2xl border bg-surface p-4 shadow-soft ${selected.has(q.id) ? "border-accent" : "border-line"}`}
            >
              <input
                type="checkbox"
                aria-label={`Choose “${q.text}”`}
                checked={selected.has(q.id)}
                onChange={() => tick(q.id)}
              />
              <span className="rounded-full bg-sky px-2.5 py-0.5 text-xs font-bold text-on-pastel">{q.level}</span>
              {editing?.id === q.id ? (
                <input
                  aria-label="Question"
                  value={editing.text}
                  maxLength={300}
                  onChange={(e) => setEditing({ id: q.id, text: e.target.value })}
                  className="min-w-64 flex-1 rounded-xl border border-line bg-paper px-3 py-1.5"
                />
              ) : (
                <span className="min-w-64 flex-1">
                  {q.status === "APPROVED" ? (
                    <Link href={`/writing-bank/${q.id}`} className="font-semibold hover:text-accent hover:underline">
                      {q.text}
                    </Link>
                  ) : (
                    <span className="font-semibold">{q.text}</span>
                  )}
                  {q.topic ? <span className="ml-2 text-xs text-muted">{q.topic}</span> : null}
                  {q.similarTo ? <LooksLike similar={q.similarTo} /> : null}
                  {q.status === "DRAFT" && q.auto ? (
                    <span className="block text-xs text-muted">On approval: {autoSummary(q.auto)}</span>
                  ) : null}
                </span>
              )}
              {q.status === "APPROVED" ? (
                <span className="text-xs text-muted">
                  {q.working ? (
                    <span data-testid="row-working" className="mr-1 font-semibold text-accent">
                      {data.restingUntil ? "⏸ Waiting: the AI is cooling down" : "⏳ Being made…"}
                    </span>
                  ) : null}
                  Hints: {hintSummary(q)} · Samples:{" "}
                  {q.samplesStatus === "APPROVED" ? "approved" : q.samplesStatus === "DRAFT" ? "to check" : "none"}
                </span>
              ) : null}
              <span className="flex flex-wrap gap-1.5">
                {editing?.id === q.id ? (
                  <>
                    <button
                      type="button"
                      disabled={pending}
                      className={small}
                      onClick={() =>
                        act(() => actions.updateQuestion(siteId, q.id, editing.text, q.topic ?? ""), "Saved.")
                      }
                    >
                      Save
                    </button>
                    <button type="button" className={small} onClick={() => setEditing(null)}>
                      Cancel
                    </button>
                  </>
                ) : (
                  <button type="button" className={small} onClick={() => setEditing({ id: q.id, text: q.text })}>
                    Edit
                  </button>
                )}
                {q.status !== "APPROVED" ? (
                  <button
                    type="button"
                    disabled={pending}
                    className={small}
                    onClick={() => act(() => actions.setQuestionStatus(siteId, q.id, "APPROVED"), "Approved.")}
                  >
                    {q.status === "ARCHIVED" ? "Restore" : "Approve"}
                  </button>
                ) : (
                  <>
                    <Link href={`/writing-bank/${q.id}`} className={small}>
                      Open
                    </Link>
                    <button
                      type="button"
                      disabled={pending}
                      className={small}
                      onClick={() => act(() => actions.setQuestionStatus(siteId, q.id, "ARCHIVED"), "Archived.")}
                    >
                      Archive
                    </button>
                  </>
                )}
                {q.status !== "APPROVED" ? (
                  <button
                    type="button"
                    disabled={pending}
                    className={`${small} hover:border-bad hover:text-bad`}
                    onClick={() => {
                      // An archived question may have approved hints and samples: deleting can't be undone.
                      if (q.status === "ARCHIVED" && !window.confirm("Delete this question for good?")) return;
                      act(
                        () => actions.deleteQuestion(siteId, q.id),
                        q.status === "ARCHIVED" ? "Deleted." : "Rejected."
                      );
                    }}
                  >
                    {q.status === "ARCHIVED" ? "Delete" : "Reject"}
                  </button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
