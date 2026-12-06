"use client";

import type { CefrLevel, SpeakingPart } from "@english/graphql";
import { useEffect, useRef, useState, useTransition } from "react";
import { languageName } from "../lib/languages";
import { RecordAnswer } from "./record-answer";
import { useReadingPrefs } from "../lib/reading-prefs";
import {
  questionById,
  questionList,
  randomQuestion,
  type SpeakingItem,
  type SpeakingQuestion,
} from "../app/speaking/actions";

const LEVELS: CefrLevel[] = ["A2", "B1", "B2", "C1"];
const PARTS: { id: SpeakingPart; name: string; what: string; tip: string }[] = [
  {
    id: "PART_1",
    name: "Part 1 · Everyday questions",
    what: "Short questions about you and your life.",
    tip: "Answer in two to four sentences, with a reason or an example.",
  },
  {
    id: "PART_2",
    name: "Part 2 · Talk about…",
    what: "A card with a topic and a few points to cover.",
    tip: "Take a minute to plan, then talk for one to two minutes. Cover each point.",
  },
  {
    id: "PART_3",
    name: "Part 3 · Discussion",
    what: "Wider questions to discuss and give opinions on.",
    tip: "Give your opinion, explain why, and add an example or a comparison.",
  },
];

/**
 * Reads a sample answer aloud: its recording when the bank has one (ADR 0042: an ElevenLabs voice the admin chose),
 * otherwise the browser's own English voice. The button stops it again.
 */
function Listen({ text, url }: { text: string; url: string | null }) {
  const [speaking, setSpeaking] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  // Shown only after a learner picks a question (never on the server), so the browser can be asked directly.
  const browserVoice = typeof window !== "undefined" && "speechSynthesis" in window;
  useEffect(
    () => () => {
      audio.current?.pause();
      if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    },
    []
  );
  if (!url && !browserVoice) return null;
  const stop = () => {
    audio.current?.pause();
    if (browserVoice) window.speechSynthesis.cancel();
    setSpeaking(false);
  };
  return (
    <button
      type="button"
      aria-pressed={speaking}
      onClick={() => {
        if (speaking) return stop();
        stop();
        if (url) {
          // A new player each time, set up before it's kept (the recording is cached by the browser).
          const player = new Audio(url);
          player.onended = () => setSpeaking(false);
          player.onerror = () => setSpeaking(false);
          audio.current = player;
          setSpeaking(true);
          void player.play().catch(() => setSpeaking(false));
          return;
        }
        const say = new SpeechSynthesisUtterance(text);
        say.lang = "en-GB";
        say.rate = 0.95;
        say.onend = () => setSpeaking(false);
        say.onerror = () => setSpeaking(false);
        setSpeaking(true);
        window.speechSynthesis.speak(say);
      }}
      className="rounded-full border border-line bg-surface px-3 py-1 text-sm font-semibold hover:border-accent aria-pressed:border-accent aria-pressed:bg-accent-soft"
    >
      {speaking ? "■ Stop" : "🔊 Listen"}
    </button>
  );
}

/** The question, then its two sample answers, folded away until the learner has tried their own. */
type Hints = NonNullable<SpeakingQuestion["hints"]>;

/** Help before answering (ADR 0042, update): ideas, a way to start, useful words and sentence structures. */
function HintsView({ h }: { h: Hints }) {
  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-line/70 bg-paper px-5 py-4 text-ink">
      {h.ideas.length ? (
        <section aria-label="Ideas to think about">
          <h3 className="font-semibold">🤔 Ideas to think about</h3>
          <ul className="mt-1 ml-5 list-disc">
            {h.ideas.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {h.start ? (
        <section aria-label="You could start with">
          <h3 className="font-semibold">🚀 You could start with</h3>
          <p className="mt-1">“{h.start.text}”</p>
          {h.start.translation ? <p className="text-sm text-muted">{h.start.translation}</p> : null}
        </section>
      ) : null}
      {h.words.length ? (
        <section aria-label="Useful words and phrases">
          <h3 className="font-semibold">📚 Useful words and phrases</h3>
          <ul className="mt-1 grid gap-x-6 gap-y-1 sm:grid-cols-2">
            {h.words.map((w) => (
              <li key={w.text}>
                <span className="font-medium">{w.text}</span>
                {w.translation ? <span className="text-sm text-muted"> – {w.translation}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {h.structures.length ? (
        <section aria-label="Impressive sentence structures">
          <h3 className="font-semibold">✨ Impressive sentence structures</h3>
          <ul className="mt-1 flex flex-col gap-2">
            {h.structures.map((x) => (
              <li key={x.pattern}>
                <p className="font-medium text-accent">{x.pattern}</p>
                {x.example ? <p>“{x.example}”</p> : null}
                {x.translation ? <p className="text-sm text-muted">{x.translation}</p> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function QuestionView({ q }: { q: SpeakingQuestion }) {
  // Hints and sample answers are tabs on one line; none is open at first (try answering first).
  const [tab, setTab] = useState<"hints" | "samples" | null>(null);
  const shown = tab === "samples";
  // Which of the question's sets of sample answers is shown (ADR 0042: up to three ways of answering).
  const [which, setWhich] = useState(0);
  const sets = q.samples ?? [];
  const set = sets[which % Math.max(sets.length, 1)];
  const recording = (kind: "NATURAL" | "ACADEMIC") =>
    q.voice?.files.find((f) => f.set === which % Math.max(sets.length, 1) && f.kind === kind)?.url ?? null;
  // Translations (ADR 0042) in the learner's language from Reading settings, under each answer when asked for.
  const [prefs] = useReadingPrefs();
  const [translated, setTranslated] = useState(false);
  const translationOf = (kind: "NATURAL" | "ACADEMIC") =>
    q.translations.find(
      (t) => t.locale === prefs.language && t.set === which % Math.max(sets.length, 1) && t.kind === kind
    )?.text ?? null;
  const hasTranslations = q.translations.some((t) => t.locale === prefs.language);
  const part = PARTS.find((p) => p.id === q.part);
  return (
    <article
      aria-labelledby="speaking-question"
      className="flex flex-col gap-4 rounded-3xl border border-line/70 bg-surface p-6 shadow-soft"
    >
      <p className="text-sm font-semibold text-accent">
        {part?.name} · {q.level}
        {q.topic ? <span className="text-muted"> · {q.topic}</span> : null}
      </p>
      <h2 id="speaking-question" className="text-2xl font-bold tracking-tight text-ink">
        {q.text}
      </h2>
      {q.prompts.length ? (
        <div>
          <p className="font-semibold text-ink">You should say:</p>
          <ul className="mt-1 ml-5 list-disc text-ink">
            {q.prompts.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {part ? <p className="rounded-2xl bg-paper px-4 py-3 text-sm text-muted">💡 {part.tip}</p> : null}
      <RecordAnswer maxSeconds={q.part === "PART_2" ? 150 : q.part === "PART_3" ? 120 : 60} />
      {q.hints || set ? (
        <div role="tablist" aria-label="Help with your answer" className="flex flex-wrap gap-2 border-b border-line">
          {(
            [
              ["hints", "💡 Hints", Boolean(q.hints)],
              ["samples", "💬 Sample answers", Boolean(set)],
            ] as const
          )
            .filter(([, , has]) => has)
            .map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`speaking-tab-${id}`}
                aria-selected={tab === id}
                aria-controls={`speaking-panel-${id}`}
                onClick={() => setTab((t) => (t === id ? null : id))}
                className="-mb-px rounded-t-2xl border border-transparent px-5 py-2 font-semibold text-muted hover:text-ink aria-selected:border-line aria-selected:border-b-surface aria-selected:bg-surface aria-selected:text-accent"
              >
                {label}
              </button>
            ))}
        </div>
      ) : null}
      {!tab && (q.hints || set) ? (
        <p className="text-sm text-muted">
          Say your own answer out loud first, then open the hints or compare with the sample answers.
        </p>
      ) : null}
      {tab === "hints" && q.hints ? (
        <div role="tabpanel" id="speaking-panel-hints" aria-labelledby="speaking-tab-hints">
          <HintsView h={q.hints} />
        </div>
      ) : null}
      {set ? (
        <div
          role={shown ? "tabpanel" : undefined}
          id="speaking-panel-samples"
          aria-labelledby={shown ? "speaking-tab-samples" : undefined}
          className={shown ? "flex flex-col gap-3" : "hidden"}
        >
          {shown && (sets.length > 1 || hasTranslations) ? (
            <div className="flex flex-wrap items-center gap-3">
              {sets.length > 1 ? (
                <>
                  <p aria-live="polite" className="text-sm font-semibold text-ink">
                    Sample {(which % sets.length) + 1} of {sets.length}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
                      setWhich((w) => (w + 1) % sets.length);
                    }}
                    className="rounded-full border border-line bg-surface px-4 py-1.5 text-sm font-semibold hover:border-accent"
                  >
                    🔄 Another sample
                  </button>
                </>
              ) : null}
              {hasTranslations ? (
                <button
                  type="button"
                  aria-pressed={translated}
                  onClick={() => setTranslated((t) => !t)}
                  className="rounded-full border border-line bg-surface px-4 py-1.5 text-sm font-semibold hover:border-accent aria-pressed:border-accent aria-pressed:bg-accent-soft"
                >
                  🌐 {translated ? "Hide translation" : `Show translation (${languageName(prefs.language)})`}
                </button>
              ) : null}
            </div>
          ) : null}
          {shown ? (
            <div key={which} className="grid gap-4 md:grid-cols-2">
              {(
                [
                  ["Natural", "Relaxed, everyday English", set.natural, recording("NATURAL"), translationOf("NATURAL")],
                  [
                    "Academic",
                    "More formal and precise",
                    set.academic,
                    recording("ACADEMIC"),
                    translationOf("ACADEMIC"),
                  ],
                ] as const
              ).map(([name, kind, sample, url, translation]) => (
                <section
                  key={name}
                  aria-label={`${name} sample answer`}
                  className="flex flex-col gap-2 rounded-2xl border border-line bg-paper p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-bold text-ink">
                      {name} <span className="text-sm font-normal text-muted">· {kind}</span>
                    </h3>
                    <Listen text={sample.text} url={url} />
                  </div>
                  <p className="leading-relaxed whitespace-pre-line text-ink">{sample.text}</p>
                  {translated && translation ? (
                    <p
                      lang={prefs.language}
                      style={prefs.translationColor ? { color: prefs.translationColor } : undefined}
                      className="border-l-2 border-accent/40 pl-3 leading-relaxed text-[var(--color-tag-blue)]"
                    >
                      {translation}
                    </p>
                  ) : null}
                  {sample.note ? <p className="text-sm text-muted">✨ {sample.note}</p> : null}
                </section>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-muted">Sample answers for this question are coming soon.</p>
      )}
    </article>
  );
}

/**
 * Speaking practice (ADR 0042): choose a level and a part, get a random approved question (or pick one from the
 * list), say an answer out loud, then compare it with the natural and academic sample answers.
 */
export function SpeakingPractice() {
  const [level, setLevel] = useState<CefrLevel>("B1");
  const [part, setPart] = useState<SpeakingPart>("PART_1");
  const [question, setQuestion] = useState<SpeakingQuestion | null>(null);
  // The questions for the level and part: shown by default, whenever no question is open.
  const [list, setList] = useState<SpeakingItem[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [seen, setSeen] = useState<string[]>([]);
  const [pending, start] = useTransition();
  const none = "There are no questions for this level and part yet. Try another one.";

  const load = (l: CefrLevel, p: SpeakingPart) =>
    start(async () => {
      const r = await questionList(l, p);
      if (!r.ok) return setMessage(r.message);
      setMessage(r.value.length ? null : none);
      setList(r.value);
    });
  // The first level and part's list, as soon as the page opens.
  useEffect(() => {
    let live = true;
    void questionList("B1", "PART_1").then((r) => {
      if (!live) return;
      if (!r.ok) return setMessage(r.message);
      setMessage(r.value.length ? null : none);
      setList(r.value);
    });
    return () => {
      live = false;
    };
  }, []);
  const choose = (l: CefrLevel, p: SpeakingPart) => {
    setLevel(l);
    setPart(p);
    setQuestion(null);
    setList(null);
    setMessage(null);
    load(l, p);
  };
  const get = () =>
    start(async () => {
      const r = await randomQuestion(level, part, seen);
      if (!r.ok) return setMessage(r.message);
      if (!r.value) {
        setQuestion(null);
        return setMessage(none);
      }
      const found = r.value;
      setMessage(null);
      setQuestion(found);
      setSeen((s) => [...s, found.id]);
    });
  const browse = () => {
    setQuestion(null);
    if (!list) load(level, part);
    else setMessage(list.length ? null : none);
  };
  const pick = (id: string) =>
    start(async () => {
      const r = await questionById(id);
      if (!r.ok || !r.value) return setMessage(r.ok ? "That question isn't available any more." : r.message);
      setMessage(null);
      setQuestion(r.value);
      setSeen((s) => [...s, id]);
    });

  const chip =
    "rounded-full border border-line bg-surface px-4 py-1.5 text-sm font-semibold hover:border-accent aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-on-accent";
  return (
    <div className="flex flex-col gap-6 font-sans">
      <div className="flex flex-col gap-4 rounded-3xl border border-line/70 bg-surface p-5 shadow-soft">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Level">
          <span className="mr-1 text-sm font-semibold text-muted">Level</span>
          {LEVELS.map((l) => (
            <button key={l} type="button" aria-pressed={level === l} onClick={() => choose(l, part)} className={chip}>
              {l}
            </button>
          ))}
        </div>
        <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label="Part">
          {PARTS.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={part === p.id}
              onClick={() => choose(level, p.id)}
              className="flex flex-col gap-0.5 rounded-2xl border border-line bg-paper p-3 text-left hover:border-accent aria-pressed:border-accent aria-pressed:bg-accent-soft"
            >
              <span className="font-semibold text-ink">{p.name}</span>
              <span className="text-sm text-muted">{p.what}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            aria-pressed={!question}
            disabled={pending}
            onClick={browse}
            className="rounded-full border border-line bg-surface px-5 py-2 font-semibold hover:border-accent aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-on-accent disabled:opacity-60"
          >
            {question ? "← Browse the questions" : "📋 Browse the questions"}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={get}
            className="rounded-full border border-line bg-surface px-5 py-2 font-semibold hover:border-accent disabled:opacity-60"
          >
            {question ? "🎲 Another random question" : "🎲 Random question"}
          </button>
        </div>
      </div>

      <div aria-live="polite">{message ? <p className="text-muted">{message}</p> : null}</div>

      {!question && list === null && !message ? <p className="text-muted">Loading the questions…</p> : null}

      {!question && list?.length ? (
        <ul aria-label="Questions" className="flex flex-col gap-2">
          {list.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => pick(item.id)}
                className="w-full rounded-2xl border border-line bg-surface px-4 py-3 text-left hover:border-accent"
              >
                {item.text}
                {item.topic ? <span className="ml-2 text-sm text-muted">· {item.topic}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {question ? <QuestionView key={question.id} q={question} /> : null}
    </div>
  );
}
