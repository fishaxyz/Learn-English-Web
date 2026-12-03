"use client";

import type { CefrLevel, WritingQuestionStatus } from "@english/graphql";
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
export function WritingBankAdmin({ siteId, initial }: { siteId: string; initial: BankOverview }) {
  const [data, setData] = useState(initial);
  const [level, setLevel] = useState<CefrLevel | null>(null);
  const [status, setStatus] = useState<WritingQuestionStatus>("DRAFT");
  const [makeLevel, setMakeLevel] = useState<CefrLevel>("B1");
  const [howMany, setHowMany] = useState(5);
  const [topic, setTopic] = useState("");
  const [auto, setAuto] = useAutoOptions();
  const [message, setMessage] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [pending, start] = useTransition();
  const wasWorking = useRef(initial.state === "WORKING");

  const refresh = useCallback(
    async (lvl = level, st = status) => {
      const r = await actions.writingBank(siteId, lvl, st);
      if (r.ok) setData(r.value);
      else setMessage({ tone: "bad", text: r.message });
    },
    [siteId, level, status]
  );

  // While the AI is writing, check every few seconds; when it's done, show the new drafts.
  useEffect(() => {
    if (data.state !== "WORKING") {
      if (wasWorking.current && data.state === "DONE") {
        wasWorking.current = false;
        setStatus("DRAFT");
        void refresh(level, "DRAFT");
        setMessage({ tone: "good", text: "New questions are ready to check." });
      }
      return;
    }
    wasWorking.current = true;
    const timer = setInterval(() => void refresh(), 4000);
    return () => clearInterval(timer);
  }, [data.state, refresh, level]);

  const countOf = (st: WritingQuestionStatus, lvl: CefrLevel | null = level) =>
    data.counts.filter((c) => c.status === st && (!lvl || c.level === lvl)).reduce((n, c) => n + c.count, 0);

  function filter(lvl: CefrLevel | null, st: WritingQuestionStatus) {
    setLevel(lvl);
    setStatus(st);
    setEditing(null);
    start(() => refresh(lvl, st));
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

  return (
    <div className="flex flex-col gap-6">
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
        <div role="group" aria-label="Level" className="flex flex-wrap gap-1.5">
          <button type="button" aria-pressed={level === null} onClick={() => filter(null, status)} className={pill}>
            All levels
          </button>
          {BANK_LEVELS.map((l) => (
            <button key={l} type="button" aria-pressed={level === l} onClick={() => filter(l, status)} className={pill}>
              {l}
            </button>
          ))}
        </div>
        <div role="tablist" aria-label="Status" className="flex flex-wrap gap-1.5">
          {STATUSES.map((s) => (
            <button
              key={s.status}
              type="button"
              role="tab"
              aria-selected={status === s.status}
              onClick={() => filter(level, s.status)}
              className={pill}
            >
              {s.label} · {countOf(s.status)}
            </button>
          ))}
        </div>
      </div>

      {message ? (
        <p role="status" className={`text-sm ${message.tone === "bad" ? "text-bad" : "text-good"}`}>
          {message.text}
        </p>
      ) : null}

      {data.questions.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line p-10 text-center text-muted">
          {status === "DRAFT"
            ? "Nothing to check. Make some questions above."
            : status === "APPROVED"
              ? "No approved questions yet."
              : "Nothing archived."}
        </p>
      ) : (
        <ul aria-label="Questions" className="flex flex-col gap-2">
          {data.questions.map((q) => (
            <li
              key={q.id}
              className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-4 shadow-soft"
            >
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
                  Hints: {q.hintLocales.length ? q.hintLocales.map((l) => LANGUAGE_NAMES[l] ?? l).join(", ") : "none"} ·
                  Samples:{" "}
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
