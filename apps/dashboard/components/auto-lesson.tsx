"use client";

import type { CefrLevel } from "@english/graphql";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { autoCreateLesson, autoWriteAgain } from "../app/(editor)/lessons/auto/actions";

const LEVELS: { level: CefrLevel; note: string }[] = [
  { level: "A2", note: "Elementary" },
  { level: "B1", note: "Intermediate" },
  { level: "B2", note: "Upper-intermediate" },
  { level: "C1", note: "Advanced" },
];
const LENGTHS = [
  { words: 400, note: "4 paragraphs" },
  { words: 600, note: "5 paragraphs" },
  { words: 800, note: "7 paragraphs" },
];

const choice =
  "rounded-full border px-4 py-1.5 text-sm font-semibold transition aria-checked:border-accent aria-checked:bg-accent aria-checked:text-on-accent border-line bg-surface hover:border-accent";
const card = "flex flex-col gap-4 rounded-3xl border border-line bg-surface p-5 shadow-soft sm:p-6";

/** The Auto Create Lesson form (ADR 0029): what to write about, for whom, how long, in which style. */
export function AutoLessonForm({ siteId }: { siteId: string }) {
  const router = useRouter();
  const [topic, setTopic] = useState("");
  const [level, setLevel] = useState<CefrLevel>("B2");
  const [words, setWords] = useState(600);
  const [examStyle, setExamStyle] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function create() {
    setProblem(null);
    start(async () => {
      const r = await autoCreateLesson({ siteId, topic: topic.trim(), level, words, examStyle });
      if (r.ok) router.push(`/lessons/${r.value}`);
      else setProblem(r.message);
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <section aria-label="What to write" className={card}>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Topic (optional)
          <input
            value={topic}
            maxLength={80}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="e.g. how bees find their way. Leave empty and the AI chooses."
            className="rounded-xl border border-line bg-paper px-3 py-2 font-normal"
          />
        </label>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-semibold">Level</span>
          <div role="radiogroup" aria-label="Level" className="flex flex-wrap gap-1.5">
            {LEVELS.map((l) => (
              <button
                key={l.level}
                type="button"
                role="radio"
                aria-checked={level === l.level}
                title={l.note}
                onClick={() => setLevel(l.level)}
                className={choice}
              >
                {l.level} <span className="font-normal opacity-80">· {l.note}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-semibold">Length</span>
          <div role="radiogroup" aria-label="Length" className="flex flex-wrap gap-1.5">
            {LENGTHS.map((l) => (
              <button
                key={l.words}
                type="button"
                role="radio"
                aria-checked={words === l.words}
                onClick={() => setWords(l.words)}
                className={choice}
              >
                About {l.words} words <span className="font-normal opacity-80">· {l.note}</span>
              </button>
            ))}
          </div>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={examStyle}
            onChange={(e) => setExamStyle(e.target.checked)}
            className="mt-1"
          />
          <span>
            <span className="font-semibold">Academic exam-style</span>
            <span className="block text-muted">
              Formal register, one clear idea per paragraph (A, B, C…) for matching questions, with details questions
              can test. Original text: no real exam names or copied exam passages.
            </span>
          </span>
        </label>
      </section>

      <section aria-label="What happens" className={`${card} text-sm`}>
        <h2 className="text-base font-extrabold">What happens next</h2>
        <ol className="flex list-decimal flex-col gap-1 pl-5">
          <li>The lesson opens at once as a draft, while the local AI writes it: an outline, then each paragraph.</li>
          <li>
            Then the lesson&apos;s helpers suggest its <strong>questions</strong>, <strong>vocabulary</strong>,{" "}
            <strong>Vietnamese translations</strong> and <strong>Analysis Mode</strong>, as drafts for you to check.
          </li>
          <li>
            You make the <strong>voice-over</strong> yourself when you&apos;re happy (it uses ElevenLabs credits), then
            publish.
          </li>
        </ol>
        <p className="text-muted">
          On this computer it takes roughly 15 to 30 minutes (longer with cool-down rests). You can leave the page.
        </p>
      </section>

      {problem ? (
        <p role="alert" className="rounded-2xl bg-bad-soft px-4 py-3 text-sm text-bad">
          {problem}
        </p>
      ) : null}
      <button
        type="button"
        onClick={create}
        disabled={pending}
        className="self-start rounded-full bg-accent px-6 py-2.5 font-semibold text-on-accent hover:bg-accent-strong disabled:opacity-50"
      >
        {pending ? "Starting…" : "✨ Create lesson"}
      </button>
    </div>
  );
}

/**
 * On a lesson made with Auto Create (ADR 0029): while the AI writes it, what's happening (the page refreshes itself
 * so the script appears when it's written); after a failure, a way to try again; once written, a reminder to check.
 */
export function AutoWriteBanner({
  state,
  localizationId,
  canRetry,
  hasScript,
}: {
  state: "IDLE" | "WORKING" | "DONE" | "FAILED";
  localizationId: string;
  canRetry: boolean;
  hasScript: boolean;
}) {
  const router = useRouter();
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (state !== "WORKING") return;
    const timer = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(timer);
  }, [state, router]);

  if (state === "IDLE") return null;
  if (state === "WORKING") {
    return (
      <p
        role="status"
        className="flex items-start gap-3 rounded-2xl bg-pastel-sky/60 px-4 py-3 text-sm text-pastel-sky-ink"
      >
        <span
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
        <span>
          <span className="font-bold">The local AI is writing this lesson.</span> First an outline, then each paragraph;
          the script appears here when it&apos;s written, then questions, vocabulary, Vietnamese translations and
          Analysis Mode are suggested below. You can leave this page.
        </span>
      </p>
    );
  }
  if (state === "FAILED" && !hasScript) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center gap-3 rounded-2xl bg-bad-soft px-4 py-3 text-sm text-bad"
      >
        <span className="font-semibold">
          The local AI couldn&apos;t write this lesson. Check it&apos;s running, then try again.
        </span>
        {canRetry ? (
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await autoWriteAgain(localizationId);
                if (r.ok) router.refresh();
                else setProblem(r.message);
              })
            }
            className="rounded-full border border-bad px-3 py-1 font-semibold hover:bg-bad hover:text-surface disabled:opacity-50"
          >
            Try again
          </button>
        ) : null}
        {problem ? <span>{problem}</span> : null}
      </div>
    );
  }
  if (state === "DONE" && hasScript) {
    return (
      <p className="rounded-2xl bg-pastel-butter/60 px-4 py-3 text-sm text-pastel-butter-ink">
        <span className="font-bold">✨ Written by the local AI.</span> Check the facts and the wording, approve the
        suggested questions, vocabulary and translations, make the voice-over, then publish.
      </p>
    );
  }
  return null;
}
