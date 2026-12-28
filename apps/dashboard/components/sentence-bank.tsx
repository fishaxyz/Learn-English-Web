"use client";

import type { CefrLevel, SentenceTopic, WritingQuestionStatus } from "@english/graphql";
import { useCallback, useEffect, useId, useRef, useState, useTransition } from "react";
import * as actions from "../app/(editor)/sentence-bank/actions";
import type { SentenceBank, SentenceFilter, SentencePromptItem } from "../app/(editor)/sentence-bank/actions";
import { Spinner } from "./editor-section";
import { CoolingDown } from "./writing-bank";

/**
 * The Sentence Bank (ADR 0048): ask the local AI for "Build a sentence" prompts at a level and on a topic, then
 * check the drafts: edit, approve or reject each, or many at once. Approved prompts can be archived later.
 */

const LEVELS: CefrLevel[] = ["A1", "A2", "B1", "B2", "C1", "C2"];
export const SENTENCE_TOPICS: { topic: SentenceTopic; label: string }[] = [
  { topic: "DAILY_LIFE", label: "Daily life" },
  { topic: "WORK", label: "Work" },
  { topic: "TRAVEL", label: "Travel" },
  { topic: "FOOD", label: "Food" },
  { topic: "STUDY", label: "Study" },
  { topic: "HEALTH", label: "Health" },
  { topic: "SHOPPING", label: "Shopping" },
];
const topicName = (t: SentenceTopic) => SENTENCE_TOPICS.find((x) => x.topic === t)?.label ?? t;
const STATUSES: { status: WritingQuestionStatus; label: string }[] = [
  { status: "DRAFT", label: "To check" },
  { status: "APPROVED", label: "Approved" },
  { status: "ARCHIVED", label: "Archived" },
];

const pill =
  "rounded-full border border-line bg-surface px-4 py-1.5 text-sm font-semibold hover:border-accent aria-selected:border-accent aria-selected:bg-accent aria-selected:text-on-accent";
const select = "rounded-xl border border-line bg-paper px-3 py-1.5 disabled:opacity-50";
const small = "rounded-full border border-line px-3 py-1 text-xs font-semibold hover:border-accent disabled:opacity-40";
const primary =
  "rounded-full bg-accent px-5 py-2 font-semibold text-on-accent hover:bg-accent-strong disabled:opacity-50";
const card = "flex flex-col gap-4 rounded-3xl border border-line bg-surface p-5 shadow-soft";

export function SentenceBankAdmin({ siteId, initial }: { siteId: string; initial: SentenceBank }) {
  const [data, setData] = useState(initial);
  const [filter, setFilter] = useState<SentenceFilter>({ level: null, topic: null, status: "DRAFT" });
  const [level, setLevel] = useState<CefrLevel>("B1");
  const [topic, setTopic] = useState<SentenceTopic>("WORK");
  const [howMany, setHowMany] = useState(10);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const wasWorking = useRef(initial.state === "WORKING");
  const ids = { level: useId(), topic: useId(), count: useId(), fLevel: useId(), fTopic: useId() };

  const refresh = useCallback(
    async (f: SentenceFilter = filter) => {
      const r = await actions.sentenceBank(siteId, f);
      if (r.ok) {
        setData(r.value);
        setSelected((s) => new Set([...s].filter((id) => r.value.prompts.some((p) => p.id === id))));
      } else setMessage({ tone: "bad", text: r.message });
    },
    [siteId, filter]
  );
  const show = (f: SentenceFilter) => {
    setFilter(f);
    setSelected(new Set());
    start(() => refresh(f));
  };

  // While the AI is writing prompts, check every few seconds; when it's done, show the new drafts.
  useEffect(() => {
    if (data.state !== "WORKING") {
      if (wasWorking.current && data.state === "DONE") {
        wasWorking.current = false;
        const next = { ...filter, status: "DRAFT" as const };
        setFilter(next);
        void refresh(next);
        setMessage({ tone: "good", text: `${data.added ?? 0} new prompts are ready to check.` });
      }
      if (data.state === "FAILED" && wasWorking.current) {
        wasWorking.current = false;
        setMessage({ tone: "bad", text: data.error ?? "The local AI couldn't write the prompts." });
      }
      return;
    }
    wasWorking.current = true;
    const timer = setInterval(() => void refresh(), 4000);
    return () => clearInterval(timer);
  }, [data.state, data.added, data.error, filter, refresh]);

  const run = (work: () => Promise<{ ok: boolean; message?: string }>, done: string) =>
    start(async () => {
      const r = await work();
      setMessage(r.ok ? { tone: "good", text: done } : { tone: "bad", text: r.message ?? "Something went wrong." });
      await refresh();
    });

  const generate = () =>
    run(
      () => actions.generatePrompts(siteId, level, topic, howMany),
      `The local AI is writing ${howMany} ${level} prompts about ${topicName(topic).toLowerCase()} in the background.`
    );
  const changeStatus = (chosen: string[], status: WritingQuestionStatus) =>
    run(
      () => actions.setPromptStatus(siteId, chosen, status),
      `${chosen.length} prompt${chosen.length === 1 ? "" : "s"} ${status === "APPROVED" ? "approved: learners get them now" : status === "ARCHIVED" ? "archived" : "back in the drafts"}.`
    );
  const reject = (chosen: string[]) => {
    if (!window.confirm(`Reject (delete) ${chosen.length} prompt${chosen.length === 1 ? "" : "s"}?`)) return;
    run(() => actions.deletePrompts(siteId, chosen), `${chosen.length} rejected.`);
  };

  const approvedIn = (l: CefrLevel) =>
    data.counts.filter((c) => c.level === l && c.status === "APPROVED").reduce((n, c) => n + c.count, 0);
  const draftsIn = (l: CefrLevel) =>
    data.counts.filter((c) => c.level === l && c.status === "DRAFT").reduce((n, c) => n + c.count, 0);
  const chosen = [...selected];
  const all = data.prompts.length > 0 && data.prompts.every((p) => selected.has(p.id));

  return (
    <div className="flex flex-col gap-6">
      {message ? (
        <p role="status" className={`text-sm font-semibold ${message.tone === "bad" ? "text-bad" : "text-good"}`}>
          {message.text}
        </p>
      ) : null}

      <section className={card} aria-label="Write new prompts">
        <h2 className="font-semibold">Write new prompts</h2>
        <div className="flex flex-wrap items-end gap-3">
          <label htmlFor={ids.level} className="flex flex-col gap-1 text-sm font-medium">
            Level
            <select
              id={ids.level}
              value={level}
              onChange={(e) => setLevel(e.target.value as CefrLevel)}
              className={select}
            >
              {LEVELS.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </label>
          <label htmlFor={ids.topic} className="flex flex-col gap-1 text-sm font-medium">
            Topic
            <select
              id={ids.topic}
              value={topic}
              onChange={(e) => setTopic(e.target.value as SentenceTopic)}
              className={select}
            >
              {SENTENCE_TOPICS.map((t) => (
                <option key={t.topic} value={t.topic}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <label htmlFor={ids.count} className="flex flex-col gap-1 text-sm font-medium">
            How many (1–20)
            <input
              id={ids.count}
              type="number"
              min={1}
              max={20}
              value={howMany}
              onChange={(e) => setHowMany(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
              className={`${select} w-24`}
            />
          </label>
          <button type="button" onClick={generate} disabled={pending || data.state === "WORKING"} className={primary}>
            Write prompts
          </button>
        </div>
        {data.state === "WORKING" ? (
          <p role="status" className="flex items-center gap-2 text-sm text-muted">
            <Spinner className="size-4" /> The local AI is writing prompts (about a minute for 10). You can leave this
            page.
          </p>
        ) : null}
        <CoolingDown until={data.restingUntil ?? null} />
        <p className="text-sm text-muted">
          Approved:{" "}
          {LEVELS.map((l, i) => (
            <span key={l}>
              {i ? " · " : ""}
              {l} {approvedIn(l)}
              {draftsIn(l) ? ` (+${draftsIn(l)} to check)` : ""}
            </span>
          ))}
        </p>
      </section>

      <section className={card} aria-label="Prompts">
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="Status" className="flex flex-wrap gap-2">
            {STATUSES.map((s) => (
              <button
                key={s.status}
                type="button"
                role="tab"
                aria-selected={filter.status === s.status}
                onClick={() => show({ ...filter, status: s.status })}
                className={pill}
              >
                {s.label}
              </button>
            ))}
          </div>
          <label htmlFor={ids.fLevel} className="ml-auto text-sm font-medium">
            Level{" "}
            <select
              id={ids.fLevel}
              value={filter.level ?? ""}
              onChange={(e) => show({ ...filter, level: (e.target.value || null) as CefrLevel | null })}
              className={select}
            >
              <option value="">All</option>
              {LEVELS.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </label>
          <label htmlFor={ids.fTopic} className="text-sm font-medium">
            Topic{" "}
            <select
              id={ids.fTopic}
              value={filter.topic ?? ""}
              onChange={(e) => show({ ...filter, topic: (e.target.value || null) as SentenceTopic | null })}
              className={select}
            >
              <option value="">All</option>
              {SENTENCE_TOPICS.map((t) => (
                <option key={t.topic} value={t.topic}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {data.prompts.length ? (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={all}
                  onChange={() => setSelected(all ? new Set() : new Set(data.prompts.map((p) => p.id)))}
                />
                Select all ({data.prompts.length})
              </label>
              {chosen.length ? (
                <>
                  <span className="text-muted">{chosen.length} chosen:</span>
                  {filter.status !== "APPROVED" ? (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => changeStatus(chosen, "APPROVED")}
                      className={small}
                    >
                      Approve
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => changeStatus(chosen, "ARCHIVED")}
                      className={small}
                    >
                      Archive
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => reject(chosen)}
                    className={`${small} text-bad`}
                  >
                    Reject
                  </button>
                </>
              ) : null}
            </div>
            <ul className="flex flex-col divide-y divide-line">
              {data.prompts.map((p) => (
                <PromptRow
                  key={p.id}
                  item={p}
                  picked={selected.has(p.id)}
                  pick={(on) =>
                    setSelected((s) => {
                      const next = new Set(s);
                      if (on) next.add(p.id);
                      else next.delete(p.id);
                      return next;
                    })
                  }
                  busy={pending}
                  onStatus={(status) => changeStatus([p.id], status)}
                  onReject={() => reject([p.id])}
                  onSave={(prompt, answer, t) =>
                    run(() => actions.updatePrompt(siteId, p.id, prompt, answer, t), "Saved.")
                  }
                />
              ))}
            </ul>
          </>
        ) : (
          <p className="rounded-2xl border border-dashed border-line p-8 text-center text-muted">
            No prompts here yet.
            {filter.status === "DRAFT" ? " Ask the local AI to write some above." : ""}
          </p>
        )}
      </section>
    </div>
  );
}

function PromptRow({
  item,
  picked,
  pick,
  busy,
  onStatus,
  onReject,
  onSave,
}: {
  item: SentencePromptItem;
  picked: boolean;
  pick: (on: boolean) => void;
  busy: boolean;
  onStatus: (status: WritingQuestionStatus) => void;
  onReject: () => void;
  onSave: (prompt: string, answer: string, topic: SentenceTopic) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [prompt, setPrompt] = useState(item.prompt);
  const [answer, setAnswer] = useState(item.answer);
  const [topic, setTopic] = useState(item.topic);
  const id = useId();
  return (
    <li className="flex items-start gap-3 py-3" data-testid="sentence-bank-row">
      <input
        type="checkbox"
        checked={picked}
        onChange={(e) => pick(e.target.checked)}
        aria-label={`Choose “${item.prompt}”`}
        className="mt-1.5"
      />
      <div className="flex flex-1 flex-col gap-1">
        {editing ? (
          <div className="flex flex-col gap-2">
            <label htmlFor={`${id}-p`} className="text-xs font-semibold text-muted">
              Prompt (word groups split by /)
            </label>
            <input id={`${id}-p`} value={prompt} onChange={(e) => setPrompt(e.target.value)} className={select} />
            <label htmlFor={`${id}-a`} className="text-xs font-semibold text-muted">
              Model answer
            </label>
            <input id={`${id}-a`} value={answer} onChange={(e) => setAnswer(e.target.value)} className={select} />
            <label htmlFor={`${id}-t`} className="text-xs font-semibold text-muted">
              Topic
            </label>
            <select
              id={`${id}-t`}
              value={topic}
              onChange={(e) => setTopic(e.target.value as SentenceTopic)}
              className={`${select} self-start`}
            >
              {SENTENCE_TOPICS.map((t) => (
                <option key={t.topic} value={t.topic}>
                  {t.label}
                </option>
              ))}
            </select>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  onSave(prompt, answer, topic);
                  setEditing(false);
                }}
                className={small}
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => {
                  setPrompt(item.prompt);
                  setAnswer(item.answer);
                  setTopic(item.topic);
                  setEditing(false);
                }}
                className={small}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="text-lg font-semibold">{item.prompt}</p>
            <p className="text-sm text-muted">
              <span className="font-semibold text-ink">Answer:</span> {item.answer}
            </p>
            <p className="text-xs text-muted">
              {item.level} · {topicName(item.topic)}
            </p>
          </>
        )}
      </div>
      {!editing ? (
        <div className="flex flex-wrap justify-end gap-1.5">
          {item.status !== "APPROVED" ? (
            <button type="button" disabled={busy} onClick={() => onStatus("APPROVED")} className={small}>
              Approve
            </button>
          ) : (
            <button type="button" disabled={busy} onClick={() => onStatus("ARCHIVED")} className={small}>
              Archive
            </button>
          )}
          <button type="button" disabled={busy} onClick={() => setEditing(true)} className={small}>
            Edit
          </button>
          {item.status === "DRAFT" ? (
            <button type="button" disabled={busy} onClick={onReject} className={`${small} text-bad`}>
              Reject
            </button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
