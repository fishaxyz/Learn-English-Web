"use client";

import type { CefrLevel, SentenceTopic } from "@english/graphql";
import { useId, useState, useTransition } from "react";
import { checkBuiltSentence, sentencePrompts, type BuiltCheck, type SentencePrompt } from "../app/writing/actions";
import { Correction } from "./marked-correction";

/**
 * Build a sentence (ADR 0047): 5 prompts of key words split by slashes ("Who / greet / new hires / Monday
 * morning?"), written by the local AI at the learner's level and topic. The learner writes one full sentence for
 * each; checking marks its mistakes in red with the fix in green, lists prompt words it leaves out, and shows a
 * model answer. A score when every prompt has been tried. Nothing is stored.
 */

const LEVELS: CefrLevel[] = ["A1", "A2", "B1", "B2", "C1", "C2"];
const TOPICS: { topic: SentenceTopic; label: string; icon: string }[] = [
  { topic: "DAILY_LIFE", label: "Daily life", icon: "🏠" },
  { topic: "WORK", label: "Work", icon: "💼" },
  { topic: "TRAVEL", label: "Travel", icon: "✈️" },
  { topic: "FOOD", label: "Food", icon: "🍜" },
  { topic: "STUDY", label: "Study", icon: "📚" },
  { topic: "HEALTH", label: "Health", icon: "🩺" },
  { topic: "SHOPPING", label: "Shopping", icon: "🛍️" },
];

type Item = SentencePrompt & {
  draft: string;
  checked: BuiltCheck | null;
  /** The sentence that was checked (the box may have changed since). */
  checkedText: string;
  solved: boolean;
  shown: boolean;
  error: string | null;
};

/** The same sentence, ignoring capitals, spaces and punctuation. */
const same = (a: string, b: string) => {
  const plain = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9']+/g, " ")
      .trim();
  return plain(a) === plain(b);
};

const chip = (on: boolean) =>
  `rounded-full border px-3 py-1 text-sm font-bold transition ${on ? "border-accent bg-accent-soft text-accent" : "border-line hover:border-accent hover:text-accent"}`;

export function BuildSentence() {
  const [level, setLevel] = useState<CefrLevel>("B1");
  const [topic, setTopic] = useState<SentenceTopic>("WORK");
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, start] = useTransition();

  const newSet = () =>
    start(async () => {
      setError(null);
      const r = await sentencePrompts(level, topic);
      if (!r.ok) {
        setError(r.message);
        return;
      }
      setItems(
        r.value.map((p) => ({
          ...p,
          draft: "",
          checked: null,
          checkedText: "",
          solved: false,
          shown: false,
          error: null,
        }))
      );
    });

  const update = (n: number, change: Partial<Item>) =>
    setItems((all) => (all ? all.map((it, i) => (i === n ? { ...it, ...change } : it)) : all));

  const tried = items?.filter((it) => it.checked).length ?? 0;
  const solved = items?.filter((it) => it.solved).length ?? 0;
  return (
    <div className="flex flex-col gap-5">
      <section
        aria-label="Choose your prompts"
        className="flex flex-col gap-4 rounded-3xl border border-line bg-surface p-5 shadow-soft sm:p-6"
      >
        <p className="text-muted">
          Use the words to write one full, correct sentence. Add the small words (a, the, on, does…) and put the verbs
          in the right form.
        </p>
        <div role="radiogroup" aria-label="Level" className="flex flex-wrap gap-1.5">
          {LEVELS.map((l) => (
            <button
              key={l}
              type="button"
              role="radio"
              aria-checked={level === l}
              onClick={() => setLevel(l)}
              className={chip(level === l)}
            >
              {l}
            </button>
          ))}
        </div>
        <div role="radiogroup" aria-label="Topic" className="flex flex-wrap gap-1.5">
          {TOPICS.map((t) => (
            <button
              key={t.topic}
              type="button"
              role="radio"
              aria-checked={topic === t.topic}
              onClick={() => setTopic(t.topic)}
              className={chip(topic === t.topic)}
            >
              <span aria-hidden="true">{t.icon}</span> {t.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={newSet}
            disabled={loading}
            className="rounded-full bg-gradient-to-br from-accent to-accent-strong px-5 py-2.5 font-bold text-on-accent shadow-button disabled:opacity-60"
          >
            {loading ? "Writing your prompts…" : items ? "↻ New set" : "Get 5 prompts"}
          </button>
          {loading ? <span className="text-sm text-muted">This takes a few seconds.</span> : null}
        </div>
        {error ? (
          <p role="alert" className="rounded-2xl bg-bad-soft px-4 py-3 text-sm font-semibold text-bad">
            {error}
          </p>
        ) : null}
      </section>

      {items ? (
        <>
          {tried === items.length ? (
            <p role="status" className="rounded-2xl bg-good-soft px-5 py-3 font-bold text-good">
              {solved === items.length ? "🎉 " : ""}Score: {solved} / {items.length} correct
              {solved < items.length ? " · fix the others and check again, or get a new set" : ""}
            </p>
          ) : null}
          <ol aria-label="Prompts" className="flex flex-col gap-4">
            {items.map((it, n) => (
              <PromptItem key={`${it.prompt}-${n}`} n={n} item={it} update={(c) => update(n, c)} />
            ))}
          </ol>
        </>
      ) : null}
    </div>
  );
}

function PromptItem({ n, item, update }: { n: number; item: Item; update: (change: Partial<Item>) => void }) {
  const [checking, start] = useTransition();
  const id = useId();
  const check = () => {
    const text = item.draft.replace(/\s+/g, " ").trim();
    if (!text) return;
    start(async () => {
      const r = await checkBuiltSentence(item.prompt, text);
      if (!r.ok) {
        update({ error: r.message });
        return;
      }
      update({ checked: r.value, checkedText: text, solved: item.solved || r.value.isCorrect, error: null });
    });
  };
  const result = item.checked;
  return (
    <li className="flex flex-col gap-3 rounded-3xl border border-line bg-surface p-5 shadow-soft">
      <label htmlFor={id} className="flex items-baseline gap-3">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-sm font-bold text-accent">
          {n + 1}
        </span>
        <span className="rounded-xl bg-paper px-4 py-3 text-lg" data-testid="sentence-prompt">
          {item.prompt}
        </span>
      </label>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          check();
        }}
        className="flex flex-col gap-2 sm:flex-row"
      >
        <input
          id={id}
          value={item.draft}
          onChange={(e) => update({ draft: e.target.value })}
          placeholder="Write the full sentence…"
          autoComplete="off"
          spellCheck
          maxLength={400}
          className="flex-1 rounded-2xl border border-line bg-paper px-4 py-3 focus:border-accent focus:outline-none"
        />
        <div className="flex gap-2">
          <button
            type="submit"
            disabled={checking || !item.draft.trim()}
            className="rounded-full bg-accent px-5 py-3 font-bold text-on-accent disabled:opacity-50"
          >
            {checking ? "Checking…" : "Check"}
          </button>
          {!result && !item.shown ? (
            <button
              type="button"
              onClick={() => update({ shown: true })}
              className="rounded-full border border-line px-4 py-3 text-sm font-bold hover:border-accent hover:text-accent"
            >
              Show answer
            </button>
          ) : null}
        </div>
      </form>
      {item.error ? (
        <p role="alert" className="text-sm font-semibold text-bad">
          {item.error}
        </p>
      ) : null}
      {result ? (
        <div className="flex flex-col gap-2" aria-live="polite">
          <p className={`font-bold ${result.isCorrect ? "text-good" : "text-bad"}`}>
            {result.isCorrect ? "✅ Correct!" : "❌ Not quite. Try again."}
          </p>
          {result.correction.issues.length ? <Correction correction={result.correction} title="Your mistakes" /> : null}
          {result.missing.length ? (
            <p className="text-sm">
              <span className="font-semibold text-bad">Missing words:</span>{" "}
              {result.missing.map((m, i) => (
                <span key={m}>
                  {i ? ", " : ""}
                  <em>{m}</em>
                </span>
              ))}
            </p>
          ) : null}
        </div>
      ) : null}
      {(result || item.shown) && !(result?.isCorrect && same(item.checkedText, item.answer)) ? (
        <p className="text-sm text-muted">
          <span className="font-semibold text-ink">{result?.isCorrect ? "Another way:" : "One correct answer:"}</span>{" "}
          <span data-testid="model-answer">{item.answer}</span>
        </p>
      ) : null}
    </li>
  );
}
