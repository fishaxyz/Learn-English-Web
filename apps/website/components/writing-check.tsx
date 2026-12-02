"use client";

import type { CefrLevel } from "@english/graphql";
import { useEffect, useRef, useState, useTransition } from "react";
import { checkWriting, newQuestion, type WritingCheck as Check } from "../app/writing/actions";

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
  const [question, setQuestion] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, start] = useTransition();
  const ask = () =>
    start(async () => {
      setProblem(null);
      const outcome = await newQuestion(level);
      if (outcome.ok) setQuestion(outcome.question);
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
  const cards = useRef<(HTMLLIElement | null)[]>([]);
  const pick = (i: number) => {
    onSelect(i);
    cards.current[i]?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };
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
        <Marked text={result.original} issues={issues} selected={selected} onPick={pick} />
        {!result.isCorrect ? (
          <p className="text-sm">
            <span className="font-bold text-good">Corrected: </span>
            <span className="font-serif text-base">{result.corrected}</span>
          </p>
        ) : null}
      </div>

      {issues.length ? (
        <ol aria-label="Mistakes" className="grid gap-3 md:grid-cols-2">
          {issues.map((issue, i) => (
            <li
              key={`${issue.start}-${issue.end}-${i}`}
              ref={(el) => {
                cards.current[i] = el;
              }}
            >
              <button
                type="button"
                aria-pressed={selected === i}
                onClick={() => onSelect(selected === i ? null : i)}
                className={`flex h-full w-full flex-col gap-2 rounded-2xl border bg-surface p-4 text-left transition hover:border-accent ${selected === i ? "border-accent ring-2 ring-accent/30" : "border-line"}`}
              >
                <span className="flex items-center gap-2">
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${CATEGORY[issue.category].chip}`}>
                    {CATEGORY[issue.category].name}
                  </span>
                  <span className="text-sm font-semibold text-muted">{issue.label}</span>
                </span>
                <Change issue={issue} />
                <span className="text-sm leading-relaxed">{issue.explanation}</span>
              </button>
            </li>
          ))}
        </ol>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        <Version icon="🗣️" title="Natural" hint="Everyday English" rewrite={result.natural} />
        <Version icon="🎓" title="Academic" hint="Formal writing" rewrite={result.academic} />
      </div>
    </section>
  );
}

/**
 * The learner's text marked as a teacher would with a red pen: wrong words struck through with the fix written
 * above, a ‸ where a word is missing (the word above it), a struck word to take out, and a wavy line with "?" for
 * a word to check. Hovering over a mark (or focusing or tapping it) shows its explanation.
 */
function Marked({
  text,
  issues,
  selected,
  onPick,
}: {
  text: string;
  issues: Issue[];
  selected: number | null;
  onPick: (i: number) => void;
}) {
  const chars = Array.from(text); // code points, as the API counts
  const parts: React.ReactNode[] = [];
  let at = 0;
  issues.forEach((issue, i) => {
    if (issue.start < at) return; // overlapping marks: the first one wins
    if (issue.start > at) parts.push(chars.slice(at, issue.start).join(""));
    const words = chars.slice(issue.start, issue.end).join("");
    parts.push(<PenMark key={i} id={i} issue={issue} words={words} open={selected === i} onPick={() => onPick(i)} />);
    at = issue.end;
  });
  if (at < chars.length) parts.push(chars.slice(at).join(""));
  return <p className="font-serif text-xl leading-[3]">{parts}</p>;
}

const PEN = "font-[family-name:var(--font-patrick)] text-bad";

function PenMark({
  id,
  issue,
  words,
  open,
  onPick,
}: {
  id: number;
  issue: Issue;
  words: string;
  open: boolean;
  onPick: () => void;
}) {
  const style = CATEGORY[issue.category];
  const tip = `pen-tip-${id}`;
  const missing = !words;
  const unsure = Boolean(words) && !issue.suggestion && issue.category === "SPELLING";
  const takeOut = Boolean(words) && !issue.suggestion && !unsure;
  const above = missing || !takeOut ? issue.suggestion || (unsure ? "?" : "") : "";
  return (
    <span className="group relative inline-block indent-0">
      <button
        type="button"
        onClick={onPick}
        aria-label={`${style.name}: ${issue.label}${words ? ` (“${words}”)` : ""}`}
        aria-describedby={tip}
        className={`rounded-md px-0.5 transition hover:bg-bad-soft focus-visible:bg-bad-soft focus-visible:outline-none ${open ? "bg-bad-soft" : ""}`}
      >
        <ruby className="[ruby-position:over]">
          {missing ? (
            <span className={`${PEN} text-2xl font-bold`}>‸</span>
          ) : (
            <span
              className={
                unsure
                  ? "underline decoration-bad decoration-wavy decoration-2 underline-offset-4"
                  : "line-through decoration-bad decoration-2"
              }
            >
              {words}
            </span>
          )}
          {above ? <rt className={`${PEN} pb-1 text-[1.35rem] leading-none tracking-wide`}>{above}</rt> : null}
        </ruby>
      </button>
      <span
        role="tooltip"
        id={tip}
        className={`pointer-events-none absolute left-1/2 top-full z-20 mt-1 flex w-max max-w-[min(18rem,80vw)] -translate-x-1/2 flex-col gap-1.5 rounded-2xl border border-line bg-surface p-3 text-left font-sans text-sm leading-snug shadow-lift transition group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100 ${open ? "visible opacity-100" : "invisible opacity-0"}`}
      >
        <span className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${style.chip}`}>{style.name}</span>
          <span className="font-semibold text-muted">{issue.label}</span>
        </span>
        <span className="text-ink">{issue.explanation}</span>
      </span>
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
