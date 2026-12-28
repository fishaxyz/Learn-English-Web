"use client";

import type { CefrLevel, SentenceTopic } from "@english/graphql";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { checkBuiltSentence, sentencePrompts, type BuiltCheck, type SentencePrompt } from "../app/writing/actions";
import { Correction } from "./marked-correction";

/**
 * Build a sentence (ADR 0047, 0048): prompts of key words split by slashes ("Who / greet / new hires / Monday
 * morning?") at the learner's level and topic (all topics mixed by default), one at a time: random approved prompts from the sentence bank, or
 * written live by the local AI when the bank has none. The learner writes one full sentence; checking marks its
 * mistakes in red with the fix in green, lists prompt words it leaves out, and shows a model answer. "Next" brings
 * another, without end, with a running score. Nothing is stored.
 */

const LEVELS: CefrLevel[] = ["A1", "A2", "B1", "B2", "C1", "C2"];
const TOPICS: { topic: SentenceTopic | null; label: string; icon: string }[] = [
  { topic: null, label: "All", icon: "🔀" },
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

const fresh = (p: SentencePrompt): Item => ({
  ...p,
  draft: "",
  checked: null,
  checkedText: "",
  solved: false,
  shown: false,
  error: null,
});

export function BuildSentence() {
  const [level, setLevel] = useState<CefrLevel>("B1");
  const [topic, setTopic] = useState<SentenceTopic | null>(null);
  const [current, setCurrent] = useState<Item | null>(null);
  const [number, setNumber] = useState(0);
  const [score, setScore] = useState({ right: 0, tried: 0 });
  const [error, setError] = useState<string | null>(null);
  // The level and topic of the prompt on screen.
  const [shownFor, setShownFor] = useState("");
  const [loading, start] = useTransition();
  // Prompts waiting their turn, and the bank prompts already practised (not shown again while there are others).
  const queue = useRef<SentencePrompt[]>([]);
  const seen = useRef<string[]>([]);
  // The level and topic the queue was filled for: changing either starts afresh.
  const queuedFor = useRef("");

  const fill = async (lvl: CefrLevel, tp: SentenceTopic | null) => {
    const r = await sentencePrompts(lvl, tp, seen.current);
    if (!r.ok) return r.message;
    const waiting = new Set(queue.current.map((p) => p.prompt));
    queue.current.push(...r.value.filter((p) => !waiting.has(p.prompt)));
    return null;
  };

  const next = () =>
    start(async () => {
      setError(null);
      const key = `${level}:${topic ?? "ALL"}`;
      if (queuedFor.current !== key) {
        queue.current = [];
        queuedFor.current = key;
      }
      if (!queue.current.length) {
        const problem = await fill(level, topic);
        if (problem) {
          setError(problem);
          return;
        }
      }
      const prompt = queue.current.shift();
      if (!prompt) {
        setError("No prompts came back. Try again in a moment.");
        return;
      }
      if (prompt.id) seen.current = [...seen.current, prompt.id].slice(-300);
      setCurrent(fresh(prompt));
      setShownFor(key);
      setNumber((n) => n + 1);
      // Fetch the next few in the background, so "Next" is quick.
      if (queue.current.length < 2) void fill(level, topic);
    });

  const update = (change: Partial<Item>) => setCurrent((c) => (c ? { ...c, ...change } : c));
  const checked = (item: Item, result: BuiltCheck) => {
    // A prompt counts once: tried when first checked, right when it's first got right.
    setScore((s) => ({
      right: s.right + (result.isCorrect && !item.solved ? 1 : 0),
      tried: s.tried + (item.checked ? 0 : 1),
    }));
  };

  const pickedChanged = current && shownFor !== `${level}:${topic ?? "ALL"}`;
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
              key={t.topic ?? "ALL"}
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
          {!current || pickedChanged ? (
            <button
              type="button"
              onClick={next}
              disabled={loading}
              className="rounded-full bg-gradient-to-br from-accent to-accent-strong px-5 py-2.5 font-bold text-on-accent shadow-button disabled:opacity-60"
            >
              {loading ? "Getting your prompt…" : current ? "Start with these" : "Start"}
            </button>
          ) : null}
          {score.tried ? (
            <p role="status" className="rounded-full bg-good-soft px-4 py-1.5 font-bold text-good">
              Score: {score.right} / {score.tried} correct
            </p>
          ) : null}
        </div>
        {error ? (
          <p role="alert" className="rounded-2xl bg-bad-soft px-4 py-3 text-sm font-semibold text-bad">
            {error}
          </p>
        ) : null}
      </section>

      {current ? (
        <PromptItem
          key={number}
          n={number - 1}
          item={current}
          update={update}
          onChecked={checked}
          onNext={next}
          loadingNext={loading}
        />
      ) : null}
    </div>
  );
}

function PromptItem({
  n,
  item,
  update,
  onChecked,
  onNext,
  loadingNext,
}: {
  n: number;
  item: Item;
  update: (change: Partial<Item>) => void;
  onChecked: (item: Item, result: BuiltCheck) => void;
  onNext: () => void;
  loadingNext: boolean;
}) {
  const [checking, start] = useTransition();
  const id = useId();
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => box.current?.focus(), []);
  const check = () => {
    const text = item.draft.replace(/\s+/g, " ").trim();
    if (!text) return;
    start(async () => {
      const r = await checkBuiltSentence(item.prompt, text);
      if (!r.ok) {
        update({ error: r.message });
        return;
      }
      onChecked(item, r.value);
      update({ checked: r.value, checkedText: text, solved: item.solved || r.value.isCorrect, error: null });
    });
  };
  const result = item.checked;
  return (
    <section
      aria-label={`Prompt ${n + 1}`}
      className="flex flex-col gap-3 rounded-3xl border border-line bg-surface p-5 shadow-soft"
    >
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
          ref={box}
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
      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
        <button
          type="button"
          onClick={onNext}
          disabled={loadingNext}
          className={`rounded-full px-5 py-2.5 font-bold disabled:opacity-60 ${result || item.shown ? "bg-gradient-to-br from-accent to-accent-strong text-on-accent shadow-button" : "border border-line hover:border-accent hover:text-accent"}`}
        >
          {loadingNext ? "Getting the next one…" : result || item.shown ? "Next →" : "Skip →"}
        </button>
        {item.id === null ? (
          <span className="text-xs text-muted">Written just now by our AI: it can make mistakes.</span>
        ) : null}
      </div>
    </section>
  );
}
