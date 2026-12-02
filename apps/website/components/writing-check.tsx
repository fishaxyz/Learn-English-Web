"use client";

import type { CefrLevel } from "@english/graphql";
import { useEffect, useState, useTransition } from "react";
import {
  checkWriting,
  newQuestion,
  writingHints,
  type Hints,
  type WritingCheck as Check,
} from "../app/writing/actions";

/**
 * The Writing check (ADR 0026), in two modes:
 * - Answer a question: the AI writes a question for the chosen level; the learner answers in a few sentences, and
 *   the check also says whether the answer answers it.
 * - Free writing: one sentence of the learner's own.
 * The result marks each mistake on the learner's words, explains it, and offers a natural and an academic version.
 * Positions from the API count Unicode code points. Both modes stay mounted, so switching keeps each one's work.
 */

export type WritingMode = "question" | "free";

type Issue = Check["issues"][number];
type Category = Issue["category"];
type Verdict = NonNullable<Check["relevance"]>["verdict"];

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
    { id: "question", label: "Answer a question", hint: "A few sentences, up to 80 words" },
    { id: "free", label: "Free writing", hint: "One sentence, up to 40 words" },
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
        <Checker maxWords={40} question={null} examples={FREE_EXAMPLES} label="Your sentence" />
      </div>
    </div>
  );
}

function QuestionMode() {
  const [level, setLevel] = useState<CefrLevel>("B1");
  // The question and the level it was written for (hints are asked at that level, even if the picker moves on).
  const [asked, setAsked] = useState<{ question: string; level: CefrLevel } | null>(null);
  const question = asked?.question ?? null;
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, start] = useTransition();
  const ask = () =>
    start(async () => {
      setProblem(null);
      const outcome = await newQuestion(level);
      if (outcome.ok) setAsked({ question: outcome.question, level });
      else setProblem(outcome.message);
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
                onClick={() => setLevel(l)}
                className={`rounded-full border px-3 py-1 text-sm font-bold transition ${level === l ? "border-accent bg-accent-soft text-accent" : "border-line hover:border-accent hover:text-accent"}`}
              >
                {l}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={ask}
            disabled={asking}
            className="ml-auto rounded-full border border-accent px-4 py-2 text-sm font-bold text-accent transition hover:bg-accent-soft disabled:opacity-50"
          >
            {asking ? "Writing a question…" : question ? "↻ New question" : "Get a question"}
          </button>
        </div>
        {question ? (
          <p className="flex items-start gap-3 text-xl font-semibold leading-snug">
            <span aria-hidden="true" className="text-2xl">
              ❓
            </span>
            <span data-testid="writing-question">{question}</span>
          </p>
        ) : (
          <p className="text-muted">
            Choose your level and press <span className="font-semibold text-ink">Get a question</span>. Then answer it
            in a few sentences.
          </p>
        )}
        {asked ? <HintsPanel key={asked.question} question={asked.question} level={asked.level} /> : null}
        {problem ? (
          <p role="alert" className="rounded-2xl bg-bad-soft px-4 py-3 text-sm font-semibold text-bad">
            {problem}
          </p>
        ) : null}
      </section>
      {question ? <Checker key={question} maxWords={80} question={question} label="Your answer" /> : null}
    </div>
  );
}

type HintsState = { status: "closed" | "loading" | "error"; message?: string } | { status: "ready"; hints: Hints };

/**
 * Help for a learner with no ideas, folded away until they ask: ideas to think about, useful words and a way to
 * start. Fetched the first time it's opened (the model takes a few seconds), then kept for this question.
 */
function HintsPanel({ question, level }: { question: string; level: CefrLevel }) {
  const [state, setState] = useState<HintsState>({ status: "closed" });
  const load = async () => {
    setState({ status: "loading" });
    const outcome = await writingHints(question, level);
    setState(outcome.ok ? { status: "ready", hints: outcome.hints } : { status: "error", message: outcome.message });
  };
  return (
    <details
      className="group rounded-2xl border border-pastel-butter-ink/25 bg-pastel-butter/60 px-4 py-3"
      onToggle={(e) => {
        if (e.currentTarget.open && (state.status === "closed" || state.status === "error")) void load();
      }}
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 font-bold text-pastel-butter-ink [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true">💡</span>
        Need ideas? Show hints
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
            Thinking of ideas for you…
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
        {state.status === "ready" ? (
          <div className="grid gap-4 text-ink sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <h3 className="text-sm font-extrabold">Ideas to think about</h3>
              <ul className="flex list-disc flex-col gap-1 pl-5">
                {state.hints.ideas.map((idea) => (
                  <li key={idea}>{idea}</li>
                ))}
              </ul>
            </div>
            <div className="flex flex-col gap-3">
              {state.hints.words.length ? (
                <div className="flex flex-col gap-1.5">
                  <h3 className="text-sm font-extrabold">Useful words</h3>
                  <ul aria-label="Useful words" className="flex flex-wrap gap-1.5">
                    {state.hints.words.map((word) => (
                      <li key={word} className="rounded-full bg-surface px-3 py-1 text-sm font-semibold">
                        {word}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {state.hints.starter ? (
                <div className="flex flex-col gap-1">
                  <h3 className="text-sm font-extrabold">You could start with</h3>
                  <p className="font-serif text-lg italic">“{state.hints.starter}”</p>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </details>
  );
}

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
  const id = question ? "answer" : "sentence";
  const [text, setText] = useState("");
  const [result, setResult] = useState<Check | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [pending, start] = useTransition();
  const words = wordsIn(text);
  const tooLong = words > maxWords;

  const check = () => {
    if (!text.trim() || tooLong || pending) return;
    setProblem(null);
    setSelected(null);
    start(async () => {
      const outcome = await checkWriting(text, question);
      if (outcome.ok) setResult(outcome.result);
      else {
        setResult(null);
        setProblem(outcome.message);
      }
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <form
        className="flex flex-col gap-3 rounded-3xl border border-line bg-surface p-5 shadow-soft sm:p-6"
        onSubmit={(e) => {
          e.preventDefault();
          check();
        }}
      >
        <label htmlFor={id} className="font-bold">
          {label}
        </label>
        <textarea
          id={id}
          value={text}
          rows={question ? 5 : 3}
          maxLength={1200}
          spellCheck
          placeholder={question ? "Answer the question in a few sentences…" : "Write one sentence in English…"}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              check();
            }
          }}
          className="w-full resize-y rounded-2xl border border-line bg-paper px-4 py-3 font-serif text-lg leading-relaxed outline-none focus:border-accent focus:ring-2 focus:ring-accent/30"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className={`text-sm ${tooLong ? "font-semibold text-bad" : "text-muted"}`} aria-live="polite">
            {words} / {maxWords} words
            {tooLong ? (question ? ": make it shorter." : ": make it shorter, one sentence at a time.") : ""}
          </p>
          <button
            type="submit"
            disabled={!text.trim() || tooLong || pending}
            className="rounded-full bg-gradient-to-br from-accent to-accent-strong px-6 py-2.5 font-bold text-on-accent shadow-button transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {pending ? "Checking…" : "Check"}
          </button>
        </div>
        {!text && !result && examples.length ? (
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
        {pending ? <Checking answer={Boolean(question)} /> : null}
        {!pending && problem ? (
          <p role="alert" className="rounded-2xl bg-bad-soft px-5 py-4 font-semibold text-bad">
            {problem}
          </p>
        ) : null}
        {!pending && result ? <Result result={result} selected={selected} onSelect={setSelected} /> : null}
      </div>
    </div>
  );
}

/** The model takes a while on this computer: say so, and count the seconds. */
function Checking({ answer }: { answer: boolean }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <div role="status" className="flex items-center gap-4 rounded-3xl border border-line bg-surface px-5 py-4">
      <span
        aria-hidden="true"
        className="size-5 animate-spin rounded-full border-2 border-accent border-t-transparent"
      />
      <div>
        <p className="font-bold">
          Checking your {answer ? "answer" : "sentence"}… {seconds} s
        </p>
        <p className="text-sm text-muted">
          {answer
            ? "Does it answer the question? Then grammar, word choice, and a natural and an academic version."
            : "Grammar, word choice, then a natural and an academic version."}
        </p>
      </div>
    </div>
  );
}

function Result({
  result,
  selected,
  onSelect,
}: {
  result: Check;
  selected: number | null;
  onSelect: (i: number | null) => void;
}) {
  const { issues, relevance } = result;
  // The mark or note under the pointer lights up its partner; a click keeps it lit (phones have no hover).
  const [hovered, setHovered] = useState<number | null>(null);
  const active = hovered ?? selected;
  const toggle = (i: number) => onSelect(selected === i ? null : i);
  const counts = issues.reduce<Partial<Record<Category, number>>>(
    (acc, i) => ({ ...acc, [i.category]: (acc[i.category] ?? 0) + 1 }),
    {}
  );
  return (
    <section aria-label="Result" className="flex flex-col gap-6">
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
          <h2 className="mr-auto text-xl font-extrabold">
            {result.isCorrect
              ? "✅ No mistakes found"
              : `${issues.length} ${issues.length === 1 ? "thing" : "things"} to fix`}
          </h2>
          {(Object.keys(CATEGORY) as Category[])
            .filter((c) => counts[c])
            .map((c) => (
              <span key={c} className={`rounded-full px-3 py-1 text-xs font-bold ${CATEGORY[c].chip}`}>
                {CATEGORY[c].name} · {counts[c]}
              </span>
            ))}
        </div>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
          <Paper result={result} active={active} onHover={setHovered} onPick={toggle} />
          {issues.length ? (
            <ol aria-label="Mistakes" className="flex flex-col gap-2">
              {issues.map((issue, i) => (
                <MarginNote
                  key={`${issue.start}-${issue.end}-${i}`}
                  n={i + 1}
                  issue={issue}
                  active={active === i}
                  onHover={(on) => setHovered(on ? i : null)}
                  onPick={() => toggle(i)}
                />
              ))}
            </ol>
          ) : null}
        </div>

        {!result.isCorrect ? (
          <p className="text-sm">
            <span className="font-bold text-good">Corrected: </span>
            <span className="font-serif text-base">{result.corrected}</span>
          </p>
        ) : null}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Version icon="🗣️" title="Natural" hint="Everyday English" rewrite={result.natural} />
        <Version icon="🎓" title="Academic" hint="Formal writing" rewrite={result.academic} />
      </div>
    </section>
  );
}

// The paper: ruled lines every LINE, a red margin rule, the learner's words in blue ink.
const LINE = "3.6rem";
const PAPER_STYLE = {
  backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent calc(${LINE} - 1px), color-mix(in oklab, var(--color-tag-blue) 22%, transparent) calc(${LINE} - 1px), color-mix(in oklab, var(--color-tag-blue) 22%, transparent) ${LINE})`,
  // Room above the first line for the fixes; the rules then fall just under each line's words.
  paddingTop: "1.75rem",
  backgroundPositionY: "0.5rem",
  lineHeight: LINE,
} as const;
const INK = "font-[family-name:var(--font-patrick)] text-[var(--color-tag-blue)]";
const PEN = "font-[family-name:var(--font-caveat)] text-bad";

/**
 * The learner's text on ruled paper, marked as a teacher would with a red pen: hand-drawn strikes with the fix
 * written above, a caret where a word is missing, a circle and "?" round a word to check, and a numbered note per
 * mark. The teacher's comment is signed off at the bottom.
 */
function Paper({
  result,
  active,
  onHover,
  onPick,
}: {
  result: Check;
  active: number | null;
  onHover: (i: number | null) => void;
  onPick: (i: number) => void;
}) {
  const chars = Array.from(result.original); // code points, as the API counts
  const parts: React.ReactNode[] = [];
  let at = 0;
  let raised = false;
  result.issues.forEach((issue, i) => {
    if (issue.start < at) return; // overlapping marks: the first one wins
    // A fix right after another one is written a little higher, so the two don't run into each other.
    raised = i > 0 && issue.start - at <= 2 && !raised;
    if (issue.start > at) parts.push(chars.slice(at, issue.start).join(""));
    parts.push(
      <PenMark
        key={i}
        n={i + 1}
        raised={raised}
        issue={issue}
        words={chars.slice(issue.start, issue.end).join("")}
        active={active === i}
        onHover={(on) => onHover(on ? i : null)}
        onPick={() => onPick(i)}
      />
    );
    at = issue.end;
  });
  if (at < chars.length) parts.push(chars.slice(at).join(""));
  const comment =
    result.comment || (result.isCorrect ? "Well done! ✓" : "Good try! Look at the red marks and try again.");
  return (
    <div className="relative self-start overflow-hidden rounded-2xl border border-line bg-paper shadow-inner">
      <div
        aria-hidden="true"
        className="absolute inset-y-0 left-8 w-0.5 bg-[color-mix(in_oklab,var(--color-bad)_45%,transparent)]"
      />
      <div style={PAPER_STYLE} className="pr-5 pb-3 pl-12">
        <p className={`text-2xl/[3.6rem] ${INK}`}>{parts}</p>
        <p data-testid="teacher-comment" className={`-rotate-1 text-[1.75rem]/[3.6rem] ${PEN}`}>
          {comment}
          {result.isCorrect ? (
            <span className="ml-3 inline-block rotate-[-8deg] rounded-full border-[3px] border-current px-3 text-xl leading-9 font-bold">
              Excellent!
            </span>
          ) : null}
        </p>
      </div>
    </div>
  );
}

// A few slightly different hand-drawn strokes, so the marks don't all look stamped.
const STRIKES = [
  "M1 6 C 20 3.5, 45 8, 70 5 S 96 4.5, 99 5.5",
  "M1 5 C 25 7, 40 3, 62 5.5 S 90 7, 99 4",
  "M1 6.5 C 18 5, 38 4, 58 6 S 85 3.5, 99 5",
];
const CIRCLE = "M10 25 C 3 10, 35 2, 62 3 S 99 11, 95 24 S 62 39, 32 36 S 1 29, 9 14";

function PenMark({
  n,
  raised,
  issue,
  words,
  active,
  onHover,
  onPick,
}: {
  n: number;
  raised: boolean;
  issue: Issue;
  words: string;
  active: boolean;
  onHover: (on: boolean) => void;
  onPick: () => void;
}) {
  const style = CATEGORY[issue.category];
  const missing = !words;
  const unsure = Boolean(words) && !issue.suggestion && issue.category === "SPELLING";
  const takeOut = Boolean(words) && !issue.suggestion && !unsure;
  const fix = unsure ? "?" : takeOut ? "" : issue.suggestion;
  return (
    <span className="relative inline-block indent-0 leading-none">
      <button
        type="button"
        onClick={onPick}
        onMouseEnter={() => onHover(true)}
        onMouseLeave={() => onHover(false)}
        onFocus={() => onHover(true)}
        onBlur={() => onHover(false)}
        aria-label={`${n}. ${style.name}: ${issue.label}${words ? ` (“${words}”)` : ""}`}
        aria-describedby={`note-${n}`}
        className={`relative rounded-md px-0.5 transition focus-visible:outline-none ${active ? "bg-bad-soft" : "hover:bg-bad-soft"}`}
      >
        {missing ? (
          <svg aria-hidden="true" viewBox="0 0 14 16" className="inline-block h-5 w-3.5 align-baseline text-bad">
            <path
              d="M1 15 L7 2 L13 15"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : (
          <span>{words}</span>
        )}
        {words && !unsure ? (
          <svg
            aria-hidden="true"
            viewBox="0 0 100 10"
            preserveAspectRatio="none"
            className="pointer-events-none absolute -inset-x-1 top-1/2 h-3 w-[calc(100%+0.5rem)] -translate-y-1/2 overflow-visible text-bad"
          >
            <path
              d={STRIKES[n % STRIKES.length]}
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        ) : null}
        {unsure ? (
          <svg
            aria-hidden="true"
            viewBox="0 0 100 40"
            preserveAspectRatio="none"
            className="pointer-events-none absolute -inset-x-2 -inset-y-2 h-[calc(100%+1rem)] w-[calc(100%+1rem)] overflow-visible text-bad"
          >
            <path d={CIRCLE} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </svg>
        ) : null}
      </button>
      {fix ? (
        <span
          data-fix=""
          className={`pointer-events-none absolute left-1/2 -translate-x-1/2 -rotate-3 whitespace-nowrap text-[1.6rem] leading-none ${raised ? "bottom-[calc(100%+1.2rem)]" : "bottom-[calc(100%+0.1rem)]"} ${PEN}`}
        >
          {fix}
        </span>
      ) : null}
      <sup
        aria-hidden="true"
        className={`ml-0.5 inline-grid size-[1.1rem] -translate-y-2 place-items-center rounded-full border-[1.5px] border-current text-[0.8rem] leading-none ${PEN}`}
      >
        {n}
      </sup>
    </span>
  );
}

/** The teacher's note in the margin for mark n: what kind of mistake, the fix, and why. */
function MarginNote({
  n,
  issue,
  active,
  onHover,
  onPick,
}: {
  n: number;
  issue: Issue;
  active: boolean;
  onHover: (on: boolean) => void;
  onPick: () => void;
}) {
  const style = CATEGORY[issue.category];
  return (
    <li id={`note-${n}`} aria-current={active ? "true" : undefined}>
      <button
        type="button"
        onClick={onPick}
        onMouseEnter={() => onHover(true)}
        onMouseLeave={() => onHover(false)}
        className={`flex w-full gap-3 rounded-2xl border p-3 text-left transition ${active ? "border-bad/50 bg-bad-soft" : "border-transparent hover:border-line"}`}
      >
        <span
          aria-hidden="true"
          className={`mt-0.5 grid size-7 shrink-0 place-items-center rounded-full border-2 border-current text-lg leading-none ${PEN}`}
        >
          {n}
        </span>
        <span className="flex min-w-0 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className={`rounded-full px-2 py-0.5 text-[0.7rem] font-bold ${style.chip}`}>{style.name}</span>
            <span className="text-xs font-semibold text-muted">{issue.label}</span>
          </span>
          <Change issue={issue} />
          <span className={`text-xl leading-snug ${PEN}`}>{issue.explanation}</span>
        </span>
      </button>
    </li>
  );
}

function Change({ issue }: { issue: Issue }) {
  if (!issue.suggestion && !issue.original) return null;
  return (
    <span className="flex flex-wrap items-center gap-1.5 font-serif text-base">
      {issue.original ? (
        <span className="text-muted line-through decoration-bad decoration-2">{issue.original}</span>
      ) : null}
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
  rewrite: Check["natural"];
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
