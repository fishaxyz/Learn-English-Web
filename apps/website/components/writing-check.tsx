"use client";

import type { CefrLevel } from "@english/graphql";
import { BuildSentence } from "./build-sentence";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import {
  bankQuestion,
  bankQuestionById,
  bankQuestions,
  checkWriting,
  newQuestion,
  reviewWriting,
  rewriteWriting,
  writingHints,
  type BankItem,
  type BankQuestion,
  type Correction,
  type Hints,
  type Review,
  type Rewrites,
  type Samples,
} from "../app/writing/actions";
import { languageName } from "../lib/languages";
import { useReadingPrefs } from "../lib/reading-prefs";

/**
 * The Writing check (ADR 0026), in two modes:
 * - Answer a question: the level's bank questions (ADR 0027) are listed to pick from, or "Get a random question"
 *   picks one (the AI writes one when the bank has none); once chosen, the list folds away until browsed again. The check also says whether the answer answers
 *   it. Bank questions bring their approved hints and sample answers.
 * - Free writing: one sentence of the learner's own.
 * The result marks each mistake on the learner's words, explains it, and offers a natural and an academic version.
 * Positions from the API count Unicode code points. Both modes stay mounted, so switching keeps each one's work.
 */

export type WritingMode = "question" | "free" | "build";

type Issue = Correction["issues"][number];
type Category = Issue["category"];
type Verdict = NonNullable<Review["relevance"]>["verdict"];

const CATEGORY: Record<Category, { name: string; mark: string; chip: string }> = {
  GRAMMAR: {
    name: "Grammar",
    mark: "bg-pastel-pink text-pastel-pink-ink decoration-pastel-pink-ink",
    chip: "bg-pastel-pink text-pastel-pink-ink",
  },
  WORD_CHOICE: {
    name: "Word choice",
    mark: "bg-pastel-lilac text-pastel-lilac-ink decoration-pastel-lilac-ink",
    chip: "bg-pastel-lilac text-pastel-lilac-ink",
  },
  SPELLING: {
    name: "Spelling",
    mark: "bg-pastel-butter text-pastel-butter-ink decoration-pastel-butter-ink",
    chip: "bg-pastel-butter text-pastel-butter-ink",
  },
  PUNCTUATION: {
    name: "Punctuation",
    mark: "bg-pastel-sky text-pastel-sky-ink decoration-pastel-sky-ink",
    chip: "bg-pastel-sky text-pastel-sky-ink",
  },
};

const VERDICT: Record<Verdict, { icon: string; title: string; box: string }> = {
  YES: { icon: "✅", title: "Answers the question", box: "bg-good-soft text-good" },
  PARTLY: { icon: "🟡", title: "Partly answers the question", box: "bg-pastel-butter text-pastel-butter-ink" },
  NO: { icon: "❌", title: "Doesn't answer the question", box: "bg-bad-soft text-bad" },
};

const LEVELS: { level: CefrLevel; hint: string }[] = [
  { level: "A2", hint: "Elementary" },
  { level: "B1", hint: "Intermediate" },
  { level: "B2", hint: "Upper-intermediate" },
  { level: "C1", hint: "Advanced" },
];

const FREE_EXAMPLES = [
  "Yesterday I go to the shop and buyed a apple.",
  "I am very interesting in learn english because it help me for find a good job.",
  "Can you make a photo of us?",
];

/** Both modes: up to 300 words (checked a paragraph at a time). */
const MAX_WORDS = 300;

const wordsIn = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

export function WritingCheck({ initialMode = "question" }: { initialMode?: WritingMode }) {
  const [mode, setMode] = useState<WritingMode>(initialMode);
  const choose = (next: WritingMode) => {
    setMode(next);
    // Remember the mode in the address (shareable, survives a reload) without a new history entry.
    const url = new URL(window.location.href);
    url.searchParams.set("mode", next);
    window.history.replaceState(null, "", url);
  };
  const tabs: { id: WritingMode; label: string; hint: string }[] = [
    { id: "question", label: "Answer a question", hint: "Up to 300 words" },
    { id: "free", label: "Free writing", hint: "Anything you like, up to 300 words" },
    { id: "build", label: "Build a sentence", hint: "Full sentences from key words" },
  ];
  return (
    <div className="flex flex-col gap-6">
      <div role="tablist" aria-label="Writing mode" className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            id={`tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={mode === t.id}
            aria-controls={`panel-${t.id}`}
            onClick={() => choose(t.id)}
            className={`flex flex-col items-start rounded-2xl border px-5 py-3 text-left transition ${mode === t.id ? "border-transparent bg-gradient-to-br from-accent to-accent-strong text-on-accent shadow-button" : "border-line bg-surface hover:border-accent hover:text-accent"}`}
          >
            <span className="font-bold">{t.label}</span>
            <span className={`text-xs ${mode === t.id ? "opacity-85" : "text-muted"}`}>{t.hint}</span>
          </button>
        ))}
      </div>
      <div id="panel-question" role="tabpanel" aria-labelledby="tab-question" hidden={mode !== "question"}>
        <QuestionMode />
      </div>
      <div id="panel-free" role="tabpanel" aria-labelledby="tab-free" hidden={mode !== "free"}>
        <Checker maxWords={MAX_WORDS} question={null} examples={FREE_EXAMPLES} label="Your writing" />
      </div>
      <div id="panel-build" role="tabpanel" aria-labelledby="tab-build" hidden={mode !== "build"}>
        <BuildSentence />
      </div>
    </div>
  );
}

/** The question being answered: from the bank (with its approved hints and samples) or written live. */
type Asked = {
  question: string;
  /** The level it was written for: live hints are asked at that level, even if the picker moves on. */
  level: CefrLevel;
  id: string | null;
  /** Approved hints from the bank, and the language they're in. */
  hints: { language: string; value: Hints } | null;
  samples: Samples | null;
};

const fromBank = (q: BankQuestion, language: string): Asked => ({
  question: q.text,
  level: q.level,
  id: q.id,
  hints: q.hints ? { language, value: q.hints } : null,
  samples: q.samples ?? null,
});

/**
 * Answer a question. Each level is its own section: its question, hints, sample answers and the learner's answer.
 * Switching level shows that level's section (or just its question list if it has none yet) and closes the hints; switching
 * back finds the earlier level's question and answer as they were, with hints already written kept for reopening.
 */
function QuestionMode() {
  const [prefs] = useReadingPrefs();
  const [level, setLevel] = useState<CefrLevel>("B1");
  const [byLevel, setByLevel] = useState<Partial<Record<CefrLevel, Asked>>>({});
  const asked = byLevel[level] ?? null;
  const question = asked?.question ?? null;
  const [problem, setProblem] = useState<string | null>(null);
  // The question list: open on a level with no question yet, folded once one is chosen; the Browse toggle opens it.
  const [browsing, setBrowsing] = useState(true);
  const [asking, start] = useTransition();
  // Bank questions seen on this visit: a new one is picked from the others while there are any.
  const seen = useRef<string[]>([]);
  /** A question for the level it was asked at (the learner may have moved on meanwhile). */
  const show = (forLevel: CefrLevel, next: Asked) => {
    if (next.id && !seen.current.includes(next.id)) seen.current.push(next.id);
    setByLevel((old) => ({ ...old, [forLevel]: next }));
    setBrowsing(false);
  };
  const switchTo = (next: CefrLevel) => {
    setLevel(next);
    setProblem(null);
    setBrowsing(!byLevel[next]);
  };
  // A random approved question from the bank; when the level has none, the AI writes one.
  const ask = () => {
    const forLevel = level;
    start(async () => {
      setProblem(null);
      const banked = await bankQuestion(forLevel, prefs.language, seen.current);
      if (banked.ok && banked.value) return show(forLevel, fromBank(banked.value, prefs.language));
      const outcome = await newQuestion(forLevel);
      if (outcome.ok)
        show(forLevel, { question: outcome.value, level: forLevel, id: null, hints: null, samples: null });
      else setProblem(outcome.message);
    });
  };
  const pick = (id: string) => {
    const forLevel = level;
    start(async () => {
      setProblem(null);
      const outcome = await bankQuestionById(id, prefs.language);
      if (outcome.ok && outcome.value) {
        show(forLevel, fromBank(outcome.value, prefs.language));
      } else setProblem(outcome.ok ? "That question isn't available any more." : outcome.message);
    });
  };
  // Every level asked so far stays mounted (hidden unless active), so its answer and written hints are kept.
  const sections = LEVELS.flatMap(({ level: l }) => {
    const a = byLevel[l];
    return a ? [{ level: l, asked: a, active: l === level }] : [];
  });
  return (
    <div className="flex flex-col gap-6">
      <section
        aria-label="Question"
        className="flex flex-col gap-4 rounded-3xl border border-line bg-surface p-5 shadow-soft sm:p-6"
      >
        <div className="flex flex-wrap items-center gap-3">
          <div role="radiogroup" aria-label="Level" className="flex flex-wrap gap-1.5">
            {LEVELS.map(({ level: l, hint }) => (
              <button
                key={l}
                type="button"
                role="radio"
                aria-checked={level === l}
                title={hint}
                onClick={() => switchTo(l)}
                className={`rounded-full border px-3 py-1 text-sm font-bold transition ${level === l ? "border-accent bg-accent-soft text-accent" : "border-line hover:border-accent hover:text-accent"}`}
              >
                {l}
              </button>
            ))}
          </div>
          <div className="ml-auto flex flex-wrap gap-2">
            {/* A toggle: active (filled) while the list is open. */}
            <button
              type="button"
              aria-pressed={browsing}
              onClick={() => setBrowsing(!browsing)}
              className={`rounded-full border px-4 py-2 text-sm font-bold transition ${browsing ? "border-accent bg-accent text-on-accent hover:bg-accent-strong" : "border-line hover:border-accent hover:text-accent"}`}
            >
              📚 Browse the question list
            </button>
            <button
              type="button"
              onClick={ask}
              disabled={asking}
              className="rounded-full border border-accent px-4 py-2 text-sm font-bold text-accent transition hover:bg-accent-soft disabled:opacity-50"
            >
              {asking ? "Finding a question…" : "🎲 Get a random question"}
            </button>
          </div>
        </div>
        {/* The level's questions, while the Browse toggle is on. */}
        {browsing ? (
          <BrowseQuestions key={level} level={level} current={asked?.id ?? null} onPick={pick} busy={asking} />
        ) : null}
        {question ? (
          <p className="flex items-start gap-3 text-xl font-semibold leading-snug">
            <span aria-hidden="true" className="text-2xl">
              ❓
            </span>
            <span data-testid="writing-question">{question}</span>
          </p>
        ) : (
          <p className="text-muted">
            Pick a question from the list, or press{" "}
            <span className="font-semibold text-ink">Get a random question</span>. Then answer it in a few sentences.
          </p>
        )}
        {sections.map((s) => (
          <div key={s.level} data-level={s.level} className={s.active ? "contents" : "hidden"}>
            <HintsPanel
              key={s.asked.question}
              question={s.asked.question}
              level={s.asked.level}
              active={s.active}
              ready={s.asked.hints?.language === prefs.language ? s.asked.hints.value : null}
            />
            {s.asked.samples ? (
              <SampleAnswers key={`samples:${s.asked.question}`} samples={s.asked.samples} active={s.active} />
            ) : null}
          </div>
        ))}
        {problem ? (
          <p role="alert" className="rounded-2xl bg-bad-soft px-4 py-3 text-sm font-semibold text-bad">
            {problem}
          </p>
        ) : null}
      </section>
      {sections.map((s) => (
        <div key={s.level} className={s.active ? "contents" : "hidden"}>
          <Checker key={s.asked.question} maxWords={MAX_WORDS} question={s.asked.question} label="Your answer" />
        </div>
      ))}
    </div>
  );
}

/** The level's approved questions from the bank, to choose one. */
function BrowseQuestions({
  level,
  current,
  onPick,
  busy,
}: {
  level: CefrLevel;
  current: string | null;
  onPick: (id: string) => void;
  busy: boolean;
}) {
  const [list, setList] = useState<{ level: CefrLevel; items: BankItem[] } | { level: CefrLevel; error: string }>();
  useEffect(() => {
    let live = true;
    void bankQuestions(level).then((outcome) => {
      if (live) setList(outcome.ok ? { level, items: outcome.value } : { level, error: outcome.message });
    });
    return () => {
      live = false;
    };
  }, [level]);
  const ready = list?.level === level ? list : undefined;
  return (
    <div className="rounded-2xl border border-line bg-paper/60 p-3">
      {!ready ? (
        <p role="status" className="text-sm text-muted">
          Loading the {level} questions…
        </p>
      ) : "error" in ready ? (
        <p className="text-sm font-semibold text-bad">{ready.error}</p>
      ) : ready.items.length === 0 ? (
        <p className="text-sm text-muted">
          There are no {level} questions in the bank yet. Press{" "}
          <span className="font-semibold text-ink">Get a random question</span> and the AI will write one for you.
        </p>
      ) : (
        <ul aria-label={`${level} questions`} className="flex max-h-72 flex-col gap-1 overflow-y-auto">
          {ready.items.map((q) => (
            <li key={q.id}>
              <button
                type="button"
                disabled={busy}
                aria-current={q.id === current ? "true" : undefined}
                onClick={() => onPick(q.id)}
                className="w-full rounded-xl px-3 py-2 text-left text-sm transition hover:bg-accent-soft aria-[current]:bg-accent-soft aria-[current]:font-semibold disabled:opacity-60"
              >
                {q.text}
                {q.topic ? <span className="ml-2 text-xs text-muted">{q.topic}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A bank question's approved natural and academic sample answers, folded away so learners try their own first. */
function SampleAnswers({ samples, active = true }: { samples: Samples; active?: boolean }) {
  const panel = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!active && panel.current) panel.current.open = false;
  }, [active]);
  return (
    <details ref={panel} className="group rounded-2xl border border-pastel-sky-ink/25 bg-pastel-sky/50 px-4 py-3">
      <summary className="flex cursor-pointer list-none items-center gap-2 font-bold text-pastel-sky-ink [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true">📝</span>
        See sample answers
        <span className="ml-1 text-xs font-semibold opacity-75">try your own first!</span>
        <span aria-hidden="true" className="ml-auto transition group-open:rotate-180">
          ▾
        </span>
      </summary>
      <div className="grid gap-3 pt-3 md:grid-cols-2">
        {(
          [
            ["Natural", "🗣️", samples.natural],
            ["Academic", "🎓", samples.academic],
          ] as const
        ).map(([name, icon, sample]) => (
          <article
            key={name}
            aria-label={`${name} sample answer`}
            className="flex flex-col gap-2 rounded-xl bg-surface p-4"
          >
            <h3 className="text-sm font-extrabold">
              <span aria-hidden="true">{icon}</span> {name}
            </h3>
            <p className="whitespace-pre-line leading-relaxed text-ink">{sample.text}</p>
            {sample.note ? <p className="text-xs text-muted">{sample.note}</p> : null}
          </article>
        ))}
      </div>
    </details>
  );
}

type HintsState = { status: "closed" | "loading" | "error"; message?: string } | { status: "ready"; hints: Hints };

/**
 * Help for a learner with no ideas, folded away until they ask: ideas to think about, useful words and impressive
 * sentence structures with translations in their Reading language, and a way to start. A bank question's approved
 * hints show at once; otherwise they're written the first time it's opened (up to a minute), then kept.
 */
function HintsPanel({
  question,
  level,
  ready,
  active = true,
}: {
  question: string;
  level: CefrLevel;
  ready: Hints | null;
  /** False when another level is shown: the panel closes (what's written is kept for reopening). */
  active?: boolean;
}) {
  const [prefs] = useReadingPrefs();
  const panel = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!active && panel.current) panel.current.open = false;
  }, [active]);
  // A bank question's approved hints are there at once; otherwise they're written when first opened.
  const [state, setState] = useState<HintsState>(ready ? { status: "ready", hints: ready } : { status: "closed" });
  const load = async () => {
    setState({ status: "loading" });
    const outcome = await writingHints(question, level, prefs.language);
    setState(outcome.ok ? { status: "ready", hints: outcome.value } : { status: "error", message: outcome.message });
  };
  const lang = languageName(prefs.language);
  return (
    <details
      ref={panel}
      className="group rounded-2xl border border-pastel-butter-ink/25 bg-pastel-butter/60 px-4 py-3"
      onToggle={(e) => {
        if (e.currentTarget.open && (state.status === "closed" || state.status === "error")) void load();
      }}
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 font-bold text-pastel-butter-ink [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true">💡</span>
        Need ideas? Show hints
        <span className="ml-1 text-xs font-semibold opacity-75">with {lang}</span>
        <span aria-hidden="true" className="ml-auto transition group-open:rotate-180">
          ▾
        </span>
      </summary>
      <div aria-live="polite" className="pt-3">
        {state.status === "loading" ? (
          <p role="status" className="flex items-center gap-2 text-sm text-muted">
            <span
              aria-hidden="true"
              className="size-4 animate-spin rounded-full border-2 border-pastel-butter-ink border-t-transparent"
            />
            Thinking of ideas, words and sentence structures for you… (up to a minute)
          </p>
        ) : null}
        {state.status === "error" ? (
          <p className="flex flex-wrap items-center gap-3 text-sm font-semibold text-bad">
            {state.message}
            <button type="button" onClick={() => void load()} className="underline underline-offset-2">
              Try again
            </button>
          </p>
        ) : null}
        {state.status === "ready" ? <HintsBody hints={state.hints} lang={prefs.language} /> : null}
      </div>
    </details>
  );
}

function HintsBody({ hints, lang }: { hints: Hints; lang: string }) {
  return (
    <div className="flex flex-col gap-5 text-ink">
      <div className="grid gap-5 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <h3 className="text-sm font-extrabold">Ideas to think about</h3>
          <ul className="flex list-disc flex-col gap-1 pl-5">
            {hints.ideas.map((idea) => (
              <li key={idea}>{idea}</li>
            ))}
          </ul>
        </div>
        {hints.starter.text ? (
          <div className="flex flex-col gap-1">
            <h3 className="text-sm font-extrabold">You could start with</h3>
            <p className="font-serif text-lg italic">“{hints.starter.text}”</p>
            {hints.starter.translation ? (
              <p lang={lang} className="text-sm text-muted">
                {hints.starter.translation}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
      {hints.words.length ? (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-sm font-extrabold">Useful words and phrases</h3>
          <ul aria-label="Useful words" className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
            {hints.words.map((w) => (
              <li key={w.text} className="flex flex-wrap items-baseline gap-x-2 rounded-xl bg-surface/80 px-3 py-1.5">
                <span className="font-semibold">{w.text}</span>
                {w.translation ? (
                  <span lang={lang} className="text-sm text-muted">
                    {w.translation}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {hints.structures.length ? (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-sm font-extrabold">Impressive sentence structures</h3>
          <ul aria-label="Sentence structures" className="flex flex-col gap-2">
            {hints.structures.map((st) => (
              <li key={st.pattern} className="flex flex-col gap-0.5 rounded-xl bg-surface/80 px-3 py-2">
                <span className="font-bold text-accent">{st.pattern}</span>
                <span className="font-serif text-base">{st.example}</span>
                {st.translation ? (
                  <span lang={lang} className="text-sm text-muted">
                    {st.translation}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/** A text's paragraphs, as the learner typed them (blank lines or line breaks between them). */
const paragraphsOf = (text: string) =>
  text
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

type Para = {
  text: string;
  status: "waiting" | "checking" | "done" | "error";
  result?: Correction;
  message?: string;
};
type Run = {
  paragraphs: Para[];
  review: { status: "waiting" | "checking" | "done" | "error"; value?: Review };
};

/**
 * The writing box and its result. A text is checked a paragraph at a time, so marks appear as each one is done;
 * then, for an answer, the whole text is read to see whether it answers the question.
 * Starting a new check abandons the one still running.
 */
function Checker({
  maxWords,
  question,
  examples = [],
  label,
}: {
  maxWords: number;
  question: string | null;
  examples?: string[];
  label: string;
}) {
  // Unique per box: each level keeps its own answer box on the page.
  const id = useId();
  const [text, setText] = useState("");
  const [run, setRun] = useState<Run | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const runs = useRef(0);
  const words = wordsIn(text);
  const tooLong = words > maxWords;
  const busy = Boolean(
    run &&
    (run.paragraphs.some((p) => p.status === "checking" || p.status === "waiting") || run.review.status === "checking")
  );

  const check = async () => {
    const paragraphs = paragraphsOf(text);
    if (!paragraphs.length || tooLong || busy) return;
    const me = ++runs.current;
    const live = () => runs.current === me;
    setProblem(null);
    setRun({ paragraphs: paragraphs.map((p) => ({ text: p, status: "waiting" })), review: { status: "waiting" } });
    const update = (i: number, change: Partial<Para>) =>
      setRun((r) => (r ? { ...r, paragraphs: r.paragraphs.map((p, j) => (j === i ? { ...p, ...change } : p)) } : r));
    for (const [i, paragraph] of paragraphs.entries()) {
      if (!live()) return;
      update(i, { status: "checking" });
      const outcome = await checkWriting(paragraph);
      if (!live()) return;
      if (outcome.ok) update(i, { status: "done", result: outcome.value });
      else {
        update(i, { status: "error", message: outcome.message });
        if (i === 0) setProblem(outcome.message);
      }
    }
    if (!live()) return;
    // The review is only needed for an answer's verdict (does it answer the question?).
    if (!question) {
      setRun((r) => (r ? { ...r, review: { status: "done" } } : r));
      return;
    }
    setRun((r) => (r ? { ...r, review: { status: "checking" } } : r));
    const reviewed = await reviewWriting(paragraphs.join("\n\n"), question);
    if (!live()) return;
    setRun((r) =>
      r ? { ...r, review: reviewed.ok ? { status: "done", value: reviewed.value } : { status: "error" } } : r
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <form
        className="flex flex-col gap-3 rounded-3xl border border-line bg-surface p-5 shadow-soft sm:p-6"
        onSubmit={(e) => {
          e.preventDefault();
          void check();
        }}
      >
        <label htmlFor={id} className="font-bold">
          {label}
        </label>
        <textarea
          id={id}
          value={text}
          rows={question ? 8 : 5}
          maxLength={3600}
          spellCheck
          placeholder={
            question
              ? "Answer the question. Start a new line for each paragraph…"
              : "Write in English: a sentence, or a few paragraphs…"
          }
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void check();
            }
          }}
          className="w-full resize-y rounded-2xl border border-line bg-paper px-4 py-3 font-serif text-lg leading-relaxed outline-none focus:border-accent focus:ring-2 focus:ring-accent/30"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className={`text-sm ${tooLong ? "font-semibold text-bad" : "text-muted"}`} aria-live="polite">
            {words} / {maxWords} words{tooLong ? ": make it shorter." : ""}
          </p>
          <button
            type="submit"
            disabled={!text.trim() || tooLong || busy}
            className="rounded-full bg-gradient-to-br from-accent to-accent-strong px-6 py-2.5 font-bold text-on-accent shadow-button transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? "Checking…" : "Check"}
          </button>
        </div>
        {!text && !run && examples.length ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">Try an example:</span>
            {examples.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => setText(example)}
                className="rounded-full border border-line bg-paper px-3 py-1 text-left hover:border-accent hover:text-accent"
              >
                {example}
              </button>
            ))}
          </div>
        ) : null}
      </form>

      <div aria-live="polite" className="contents">
        {problem && run?.paragraphs.every((p) => p.status === "error") ? (
          <p role="alert" className="rounded-2xl bg-bad-soft px-5 py-4 font-semibold text-bad">
            {problem}
          </p>
        ) : run ? (
          <Result run={run} question={question} busy={busy} />
        ) : null}
      </div>
    </div>
  );
}

/** While the model works: which paragraph, and the seconds so far (it takes a while on this computer). */
function Progress({ run }: { run: Run }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const total = run.paragraphs.length;
  const at = run.paragraphs.findIndex((p) => p.status === "checking");
  const what =
    at >= 0
      ? total > 1
        ? `Checking paragraph ${at + 1} of ${total}…`
        : "Checking your writing…"
      : "Checking that it answers the question…";
  return (
    <div role="status" className="flex items-center gap-4 rounded-3xl border border-line bg-surface px-5 py-4">
      <span
        aria-hidden="true"
        className="size-5 animate-spin rounded-full border-2 border-accent border-t-transparent"
      />
      <div>
        <p className="font-bold">
          {what} {seconds} s
        </p>
        <p className="text-sm text-muted">Marks appear on each paragraph as soon as it is checked.</p>
      </div>
    </div>
  );
}

function Result({ run, question, busy }: { run: Run; question: string | null; busy: boolean }) {
  // Mistakes are numbered through the whole text; each paragraph's first one.
  const offsets: number[] = [];
  let count = 0;
  for (const p of run.paragraphs) {
    offsets.push(count);
    count += p.result?.issues.length ?? 0;
  }
  const issues = run.paragraphs.flatMap((p) => p.result?.issues ?? []);
  const counts = issues.reduce<Partial<Record<Category, number>>>(
    (acc, i) => ({ ...acc, [i.category]: (acc[i.category] ?? 0) + 1 }),
    {}
  );
  const allDone = run.paragraphs.every((p) => p.status === "done");
  const relevance = run.review.value?.relevance;
  const things = `${count} ${count === 1 ? "thing" : "things"} to fix`;
  return (
    <section aria-label="Result" className="flex flex-col gap-6">
      {busy ? <Progress run={run} /> : null}
      {relevance ? (
        <div
          aria-label="Does it answer the question?"
          className={`flex items-start gap-3 rounded-3xl px-5 py-4 ${VERDICT[relevance.verdict].box}`}
        >
          <span aria-hidden="true" className="text-2xl">
            {VERDICT[relevance.verdict].icon}
          </span>
          <div className="flex flex-col gap-1">
            <h2 className="text-lg font-extrabold">{VERDICT[relevance.verdict].title}</h2>
            {relevance.feedback ? <p className="text-ink">{relevance.feedback}</p> : null}
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-4 rounded-3xl border border-line bg-surface p-5 shadow-soft sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <div className="mr-auto flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 className="text-xl font-extrabold">
              {!allDone ? (busy ? `${things} so far…` : things) : count ? things : "✅ No mistakes found"}
            </h2>
            {count ? (
              <p
                data-testid="hover-notice"
                className="rounded-full bg-accent/10 px-3 py-1 text-xs font-semibold text-accent"
              >
                💡 Hover over (or tap) a highlighted mistake to see why
              </p>
            ) : null}
          </div>
          {(Object.keys(CATEGORY) as Category[])
            .filter((c) => counts[c])
            .map((c) => (
              <span key={c} className={`rounded-full px-3 py-1 text-xs font-bold ${CATEGORY[c].chip}`}>
                {CATEGORY[c].name} · {counts[c]}
              </span>
            ))}
        </div>
        {run.paragraphs.map((p, i) => (
          <Marked key={i} para={p} offset={offsets[i] ?? 0} />
        ))}
        {allDone && count ? (
          <div className="flex flex-col gap-1 text-sm">
            <span className="font-bold text-good">Corrected:</span>
            {run.paragraphs.map((p, i) => (
              <Fixed key={i} para={p} offset={offsets[i] ?? 0} />
            ))}
          </div>
        ) : null}
      </div>

      <section aria-label="Better versions" className="flex flex-col gap-3">
        <h2 className="text-lg font-extrabold">Better versions</h2>
        {run.paragraphs.map((p, i) => (
          <BetterVersions
            key={`${i}-${p.text}`}
            text={p.text}
            question={question}
            label={run.paragraphs.length > 1 ? `paragraph ${i + 1}` : null}
          />
        ))}
      </section>
    </section>
  );
}

/**
 * One paragraph with each mistake marked by colour; a missing word shows as ‸ where it goes. A click on a mark
 * (or a tap, which focuses it) pops up its explanation. Paragraphs still being checked are shown faded.
 */
function Marked({ para, offset }: { para: Para; offset: number }) {
  if (!para.result) {
    return (
      <p
        data-status={para.status}
        className={`font-serif text-xl leading-loose ${para.status === "error" ? "" : "text-muted"}`}
      >
        {para.text}
        {para.status === "checking" ? (
          <span className="ml-2 animate-pulse font-sans text-sm text-muted">checking…</span>
        ) : para.status === "error" ? (
          <span className="ml-2 font-sans text-sm font-semibold text-bad">{para.message}</span>
        ) : null}
      </p>
    );
  }
  const chars = Array.from(para.result.original); // code points, as the API counts
  const parts: React.ReactNode[] = [];
  let at = 0;
  para.result.issues.forEach((issue, k) => {
    const i = offset + k;
    if (issue.start < at) return; // overlapping marks: the first one wins
    if (issue.start > at) parts.push(chars.slice(at, issue.start).join(""));
    const words = chars.slice(issue.start, issue.end).join("");
    const style = CATEGORY[issue.category];
    parts.push(
      <span key={i} className="group relative inline-block">
        <button
          type="button"
          aria-label={`${style.name}: ${issue.label}${words ? ` (“${words}”)` : ""}`}
          aria-describedby={`explain-${i}`}
          className={`rounded-md px-0.5 underline decoration-2 underline-offset-4 transition focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none ${style.mark}`}
        >
          {words || <span aria-hidden="true">‸</span>}
        </button>
        <Explain id={`explain-${i}`} issue={issue} />
      </span>
    );
    at = issue.end;
  });
  if (at < chars.length) parts.push(chars.slice(at).join(""));
  return (
    <p data-status="done" className="font-serif text-xl leading-loose">
      {parts}
    </p>
  );
}

/** A paragraph's natural and academic versions, written only when the learner asks. */
function BetterVersions({ text, question, label }: { text: string; question: string | null; label: string | null }) {
  const [state, setState] = useState<
    { status: "idle" | "loading" } | { status: "error"; message: string } | { status: "done"; value: Rewrites }
  >({ status: "idle" });
  const load = async () => {
    setState({ status: "loading" });
    const outcome = await rewriteWriting(text, question);
    setState(outcome.ok ? { status: "done", value: outcome.value } : { status: "error", message: outcome.message });
  };
  if (state.status === "done") {
    return (
      <div className="flex flex-col gap-2">
        {label ? <h3 className="text-sm font-bold text-muted capitalize">{label}</h3> : null}
        <div className="grid gap-4 md:grid-cols-2">
          <Version icon="🗣️" title="Natural" hint="Everyday English" rewrite={state.value.natural} />
          <Version icon="🎓" title="Academic" hint="Formal writing" rewrite={state.value.academic} />
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-line bg-surface/60 px-4 py-3">
      <button
        type="button"
        onClick={() => void load()}
        disabled={state.status === "loading"}
        className="rounded-full border border-accent px-4 py-1.5 text-sm font-bold text-accent transition hover:bg-accent-soft disabled:opacity-60"
      >
        {state.status === "loading"
          ? "Writing them…"
          : `✨ Show natural & academic versions${label ? ` of ${label}` : ""}`}
      </button>
      {state.status === "loading" ? <span className="text-sm text-muted">This takes up to a minute.</span> : null}
      {state.status === "error" ? <span className="text-sm font-semibold text-bad">{state.message}</span> : null}
    </div>
  );
}

/** The corrected paragraph, each fix highlighted; hovering one (or a tap) explains it. */
function Fixed({ para, offset }: { para: Para; offset: number }) {
  if (!para.result) return <p className="font-serif text-lg leading-relaxed">{para.text}</p>;
  const chars = Array.from(para.result.corrected); // code points, as the API counts
  const fixes = para.result.issues
    .map((issue, k) => ({ issue, i: offset + k }))
    .filter(({ issue }) => issue.fixStart != null && issue.fixEnd != null && issue.fixEnd > issue.fixStart)
    .sort((a, b) => (a.issue.fixStart ?? 0) - (b.issue.fixStart ?? 0));
  const parts: React.ReactNode[] = [];
  let at = 0;
  for (const { issue, i } of fixes) {
    const start = issue.fixStart ?? 0;
    const end = issue.fixEnd ?? 0;
    if (start < at) continue;
    if (start > at) parts.push(chars.slice(at, start).join(""));
    const words = chars.slice(start, end).join("");
    parts.push(
      <span key={i} className="group relative inline-block">
        <button
          type="button"
          data-fix=""
          aria-label={`Fixed: ${words}`}
          aria-describedby={`explain-fix-${i}`}
          className="rounded-md bg-good-soft px-0.5 font-semibold text-good transition focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
        >
          {words}
        </button>
        <Explain id={`explain-fix-${i}`} issue={issue} />
      </span>
    );
    at = end;
  }
  if (at < chars.length) parts.push(chars.slice(at).join(""));
  return <p className="font-serif text-lg leading-relaxed">{parts}</p>;
}

/** The pop-up card over a mark or a fix: what kind of mistake, the change, and why. */
function Explain({ id, issue }: { id: string; issue: Issue }) {
  const style = CATEGORY[issue.category];
  return (
    <span
      role="tooltip"
      id={id}
      className="pointer-events-none invisible absolute top-full left-1/2 z-30 mt-2 flex w-max max-w-[min(20rem,80vw)] -translate-x-1/2 flex-col gap-1.5 rounded-2xl border border-line bg-surface p-3 text-left font-sans text-sm leading-snug text-ink opacity-0 shadow-lift transition group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100"
    >
      <span className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${style.chip}`}>{style.name}</span>
        <span className="font-semibold text-muted">{issue.label}</span>
      </span>
      <Change issue={issue} />
      <span>{issue.explanation}</span>
    </span>
  );
}

function Change({ issue }: { issue: Issue }) {
  if (!issue.suggestion && !issue.original) return null;
  return (
    <span className="flex flex-wrap items-center gap-2 font-serif text-lg">
      {issue.original ? <span className="text-bad line-through decoration-2">{issue.original}</span> : null}
      {issue.original && issue.suggestion ? <span aria-label="becomes">→</span> : null}
      {issue.suggestion ? (
        <span className="font-semibold text-good">{issue.suggestion}</span>
      ) : issue.original && issue.category !== "SPELLING" ? (
        <span className="text-sm text-muted">(take it out)</span>
      ) : null}
      {!issue.original && issue.suggestion ? <span className="text-sm text-muted">(add)</span> : null}
    </span>
  );
}

function Version({
  icon,
  title,
  hint,
  rewrite,
}: {
  icon: string;
  title: string;
  hint: string;
  rewrite: Rewrites["natural"];
}) {
  const [copied, setCopied] = useState(false);
  return (
    <article
      aria-label={`${title} version`}
      className="flex flex-col gap-3 rounded-3xl border border-line bg-surface p-5 shadow-soft"
    >
      <header className="flex items-center gap-2">
        <span aria-hidden="true" className="text-2xl">
          {icon}
        </span>
        <div className="mr-auto">
          <h3 className="font-extrabold">{title}</h3>
          <p className="text-xs text-muted">{hint}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(rewrite.text).then(() => setCopied(true));
          }}
          className="rounded-full border border-line px-3 py-1 text-xs font-semibold hover:border-accent hover:text-accent"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </header>
      <p className="font-serif text-lg leading-relaxed">{rewrite.text}</p>
      {rewrite.note ? <p className="text-sm text-muted">{rewrite.note}</p> : null}
    </article>
  );
}
