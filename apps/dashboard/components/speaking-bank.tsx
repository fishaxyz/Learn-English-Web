"use client";

import type { CefrLevel, SpeakingPart, WritingQuestionStatus } from "@english/graphql";
import { useCallback, useEffect, useState, useTransition } from "react";
import * as actions from "../app/(editor)/speaking-bank/actions";
import { voiceCatalog } from "../app/(editor)/lessons/[id]/actions";
import { confirmCost, OverQuota, remainingOf, VoicePicker, type Catalog } from "./voice-picker";
import type { SpeakingFilter, SpeakingOverview, SpeakingQuestion } from "../app/(editor)/speaking-bank/actions";
import { SpeakingTaskStatus } from "./speaking-task";
import { SpeakingPackUpload } from "./speaking-pack-upload";
import { SpeakingHintsPanel } from "./speaking-hints";

const LEVELS: CefrLevel[] = ["A2", "B1", "B2", "C1"];
const PARTS: { id: SpeakingPart; label: string; short: string }[] = [
  { id: "PART_1", label: "Part 1 · Short everyday questions", short: "Part 1" },
  { id: "PART_2", label: "Part 2 · A “talk about…” card", short: "Part 2" },
  { id: "PART_3", label: "Part 3 · Discussion", short: "Part 3" },
];
const TABS: { id: WritingQuestionStatus; label: string }[] = [
  { id: "DRAFT", label: "Drafts" },
  { id: "APPROVED", label: "Approved" },
  { id: "ARCHIVED", label: "Archived" },
];
const partShort = (p: SpeakingPart) => PARTS.find((x) => x.id === p)?.short ?? p;

const field =
  "rounded-xl border border-line bg-surface px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60";
const button =
  "rounded-full border border-line bg-surface px-4 py-1.5 text-sm font-semibold hover:border-accent disabled:opacity-50";
const primary =
  "rounded-full bg-accent px-4 py-1.5 text-sm font-semibold text-on-accent hover:bg-accent-strong disabled:opacity-50";

type Notice = { tone: "good" | "bad"; text: string } | null;

type Answer = { text: string; note: string };
const LANGUAGES = [
  { id: "vi", name: "Vietnamese" },
  { id: "fr", name: "French" },
  { id: "de", name: "German" },
] as const;

type SetState = { voice: "done" | "stale" | "none"; locales: { id: string; name: string; stale: boolean }[] };

/** Whether set `i`'s two answers have been read aloud and translated, and whether those still match the answers. */
function setState(q: SpeakingQuestion, i: number): SetState {
  const files = q.voice?.files.filter((f) => f.set === i) ?? [];
  const voice = files.length < 2 ? "none" : files.some((f) => f.stale) ? "stale" : "done";
  const locales = LANGUAGES.flatMap((l) => {
    const both = q.translations.filter((t) => t.set === i && t.locale === l.id);
    return both.length ? [{ id: l.id, name: l.name, stale: both.length < 2 || both.some((t) => t.stale) }] : [];
  });
  return { voice, locales };
}

/** A set's voice-over and translations at a glance: done, out of date (the answer changed since) or not made. */
function SetStatus({ state }: { state: SetState }) {
  const chip = "rounded-full px-2.5 py-0.5 text-xs font-semibold";
  const tone = { done: "bg-good/10 text-good", stale: "bg-bad/10 text-bad", none: "bg-line/60 text-muted" };
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label="Voice-over and translations of this set">
      <span className={`${chip} ${tone[state.voice]}`}>
        🎙{" "}
        {state.voice === "done"
          ? "Voice-over done"
          : state.voice === "stale"
            ? "Voice-over out of date"
            : "No voice-over"}
      </span>
      {state.locales.length ? (
        state.locales.map((l) => (
          <span key={l.id} className={`${chip} ${l.stale ? tone.stale : tone.done}`}>
            🌐 {l.name} {l.stale ? "out of date" : "translated"}
          </span>
        ))
      ) : (
        <span className={`${chip} ${tone.none}`}>🌐 Not translated</span>
      )}
    </div>
  );
}

/** "Translate…" (ADR 0042): Qwen3-14B translates every saved sample answer into the chosen languages. */
function TranslatePanel({
  q,
  siteId,
  onClose,
  onDone,
}: {
  q: SpeakingQuestion;
  siteId: string;
  onClose: () => void;
  onDone: (notice: Notice) => void;
}) {
  const [chosen, setChosen] = useState<string[]>(["vi"]);
  const [pending, start] = useTransition();
  const count = (q.samples ?? []).length * 2;
  return (
    <div
      role="group"
      aria-label="Translate"
      className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-3"
    >
      <p className="text-sm text-muted">
        The local AI (Qwen3-14B) translates all {count} saved answers into each language you choose. Learners see them
        at once; you can correct any of them below each answer.
      </p>
      <div className="flex flex-wrap gap-4 text-sm">
        {LANGUAGES.map((l) => (
          <label key={l.id} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={chosen.includes(l.id)}
              onChange={(e) => setChosen((now) => (e.target.checked ? [...now, l.id] : now.filter((x) => x !== l.id)))}
            />
            {l.name}
          </label>
        ))}
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          className={primary}
          disabled={pending || !chosen.length}
          onClick={() =>
            start(async () => {
              const r = await actions.generateTranslations(siteId, q.id, chosen);
              if (r.ok) onClose();
              onDone(r.ok ? { tone: "good", text: "Translating the answers…" } : { tone: "bad", text: r.message });
            })
          }
        >
          🌐 Translate
        </button>
        <button type="button" className={button} onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/** One answer's translation, correctable: saved when the admin presses Save. */
function TranslationField({
  q,
  siteId,
  t,
  onDone,
}: {
  q: SpeakingQuestion;
  siteId: string;
  t: SpeakingQuestion["translations"][number];
  onDone: (notice: Notice) => void;
}) {
  const [text, setText] = useState(t.text);
  const [seen, setSeen] = useState(t.text);
  if (t.text !== seen) {
    setSeen(t.text);
    setText(t.text);
  }
  const [pending, start] = useTransition();
  const name = LANGUAGES.find((l) => l.id === t.locale)?.name ?? t.locale;
  return (
    <div className="flex flex-col gap-1">
      <label className="flex flex-col gap-1 text-xs font-medium text-muted">
        {name}
        <textarea rows={3} className={field} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="flex items-center gap-2 text-xs">
        {text !== t.text ? (
          <button
            type="button"
            className={button}
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await actions.updateTranslation(siteId, q.id, t.locale, t.set, t.kind, text);
                onDone(r.ok ? { tone: "good", text: `${name} translation saved.` } : { tone: "bad", text: r.message });
              })
            }
          >
            Save
          </button>
        ) : null}
        {t.stale ? <span className="text-bad">The answer changed since: translate it again.</span> : null}
      </div>
    </div>
  );
}

/**
 * "Make voice…" (ADR 0042): one ElevenLabs voice reads every saved sample answer of the question (all three sets,
 * natural and academic). The same voice picker as a reading's voice-over: filter, hear a sample, see the cost.
 */
function VoicePanel({
  q,
  siteId,
  onClose,
  onDone,
}: {
  q: SpeakingQuestion;
  siteId: string;
  onClose: () => void;
  onDone: (notice: Notice) => void;
}) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string[]>(q.voice ? [q.voice.voiceId] : []);
  const [pending, start] = useTransition();
  useEffect(() => {
    void voiceCatalog(siteId).then((r) => (r.ok ? setCatalog(r.catalog) : setError(r.message)));
  }, [siteId]);
  const answers = (q.samples ?? []).flatMap((x) => [x.natural.text, x.academic.text]);
  const characters = answers.reduce((n, t) => n + t.trim().length, 0);
  const remaining = catalog ? remainingOf(catalog) : null;
  return (
    <div
      role="group"
      aria-label="Make voice"
      className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-3"
    >
      <p className="text-sm text-muted">
        One voice reads all {answers.length} saved answers ({(q.samples ?? []).length} sets, natural and academic):
        about {characters.toLocaleString("en")} characters. Learners can then listen to each answer.
      </p>
      {error ? <p className="text-sm text-bad">The voices couldn&apos;t be loaded: {error}</p> : null}
      {!catalog && !error ? <p className="text-sm text-muted">Loading voices…</p> : null}
      {catalog ? (
        <VoicePicker
          catalog={catalog}
          characters={characters}
          chosen={chosen}
          // One voice reads them all: choosing another replaces it.
          onChange={(ids) => setChosen(ids.slice(-1))}
        />
      ) : null}
      {remaining != null && characters > remaining ? <OverQuota /> : null}
      <div className="flex gap-2">
        <button
          type="button"
          className={primary}
          disabled={pending || !chosen.length || !catalog}
          onClick={() => {
            const voiceId = chosen[0];
            if (!voiceId || !confirmCost(catalog, `a voice for all ${answers.length} answers`, characters)) return;
            start(async () => {
              const r = await actions.generateVoice(siteId, q.id, voiceId);
              if (r.ok) onClose();
              onDone(r.ok ? { tone: "good", text: "Making the voice…" } : { tone: "bad", text: r.message });
            });
          }}
        >
          🎙 Make voice
        </button>
        <button type="button" className={button} onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}
type SampleSet = { natural: Answer; academic: Answer };
const copySets = (sets: readonly SampleSet[] | null | undefined): SampleSet[] =>
  (sets ?? []).map((x) => ({ natural: { ...x.natural }, academic: { ...x.academic } }));

/**
 * A question's sample answers (ADR 0042): three sets, each a different way of answering (natural and academic).
 * Make them, switch between them, edit them, approve them all together.
 */
function Samples({
  q,
  siteId,
  restingUntil,
  onDone,
}: {
  q: SpeakingQuestion;
  siteId: string;
  restingUntil: string | null;
  onDone: (notice: Notice) => void;
}) {
  const [pending, start] = useTransition();
  const [sets, setSets] = useState<SampleSet[]>(() => copySets(q.samples));
  const [at, setAt] = useState(0);
  // New samples from the AI replace what's shown (the admin's unsaved edits too: they asked for new ones). Compared
  // by content: the page refreshes every few seconds while a task runs, and that mustn't undo edits or switch tabs.
  const [seen, setSeen] = useState(() => JSON.stringify(q.samples));
  const latest = JSON.stringify(q.samples);
  if (latest !== seen) {
    setSeen(latest);
    setSets(copySets(q.samples));
    if ((q.samples?.length ?? 0) <= at) setAt(0);
  }
  const working = q.samplesState === "WORKING";
  const [voicing, setVoicing] = useState(false);
  const [translating, setTranslating] = useState(false);
  const translateWorking = q.translateState === "WORKING";
  const voiceWorking = q.voiceState === "WORKING";
  const fileOf = (kind: "NATURAL" | "ACADEMIC") => q.voice?.files.find((f) => f.set === at && f.kind === kind);
  const [remaking, setRemaking] = useState(false);
  const make = (only: number | null = null) =>
    start(async () => {
      setRemaking(false);
      const r = await actions.generateSamples(siteId, q.id, only);
      onDone(
        r.ok
          ? {
              tone: "good",
              text: only === null ? "Making three new sets of sample answers…" : `Making Sample ${only + 1} again…`,
            }
          : { tone: "bad", text: r.message }
      );
    });
  if (!sets.length) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-xl bg-paper px-3 py-2 text-sm">
        {working ? (
          <div className="flex-1">
            <SpeakingTaskStatus kind="samples" task={q.samplesTask} restingUntil={restingUntil} />
          </div>
        ) : (
          <>
            <span className="text-muted">
              {q.samplesState === "FAILED" ? "The sample answers couldn't be made." : "No sample answers yet."}
            </span>
            <button type="button" className={button} disabled={pending} onClick={() => make()}>
              ✨ Make sample answers
            </button>
          </>
        )}
      </div>
    );
  }
  const current = sets[Math.min(at, sets.length - 1)] ?? sets[0];
  const change = (kind: "natural" | "academic", value: Answer) =>
    setSets((all) => all.map((x, i) => (i === at ? { ...x, [kind]: value } : x)));
  const box = (label: string, kind: "natural" | "academic") => {
    const value = current?.[kind] ?? { text: "", note: "" };
    const file = fileOf(kind === "natural" ? "NATURAL" : "ACADEMIC");
    return (
      <div className="flex flex-col gap-1.5">
        {file ? (
          <div className="flex flex-col gap-1">
            <audio
              controls
              preload="none"
              src={file.url}
              aria-label={`${label} answer, read aloud`}
              className="h-9 w-full"
            />
            {file.stale ? (
              <p className="text-xs text-bad">
                Edited since it was read: make the voice again for learners to hear it.
              </p>
            ) : null}
          </div>
        ) : null}
        <label className="flex flex-col gap-1 text-sm font-medium">
          {label}
          <textarea
            rows={5}
            className={field}
            value={value.text}
            onChange={(e) => change(kind, { ...value, text: e.target.value })}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          What makes it so
          <input
            className={field}
            value={value.note}
            onChange={(e) => change(kind, { ...value, note: e.target.value })}
          />
        </label>
        {q.translations
          .filter((t) => t.set === at && t.kind === (kind === "natural" ? "NATURAL" : "ACADEMIC"))
          .map((t) => (
            <TranslationField key={`${t.locale}-${t.set}-${t.kind}`} q={q} siteId={siteId} t={t} onDone={onDone} />
          ))}
      </div>
    );
  };
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-paper p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-semibold">
          Sample answers ·{" "}
          {q.samplesStatus === "APPROVED" ? (
            <span className="text-good">Approved</span>
          ) : (
            <span className="text-muted">Draft: check them</span>
          )}
        </span>
        <span className="flex flex-wrap gap-2">
          <button
            type="button"
            className={button}
            disabled={voiceWorking}
            aria-expanded={voicing}
            onClick={() => setVoicing((v) => !v)}
          >
            {voiceWorking ? "🎙 Making the voice…" : q.voice ? "🎙 Make voice again…" : "🎙 Make voice…"}
          </button>
          <button
            type="button"
            className={button}
            disabled={translateWorking}
            aria-expanded={translating}
            onClick={() => setTranslating((v) => !v)}
          >
            {translateWorking ? "🌐 Translating…" : "🌐 Translate…"}
          </button>
          <button
            type="button"
            className={button}
            disabled={pending || working}
            aria-expanded={remaking}
            onClick={() => setRemaking((v) => !v)}
          >
            {working ? "Making again…" : "✨ Make again…"}
          </button>
        </span>
      </div>
      {remaking ? (
        <div className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-3 text-sm">
          <p className="text-muted">
            The new answers replace the old ones and go back to draft. Their voice-over and translations are removed:
            make them again afterwards.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primary} disabled={pending} onClick={() => make()}>
              ✨ All {sets.length > 1 ? `${sets.length} sets` : "sets"}
            </button>
            <button type="button" className={button} disabled={pending} onClick={() => make(at)}>
              ✨ Only Sample {at + 1} (shown below)
            </button>
            <button type="button" className={button} onClick={() => setRemaking(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      <SpeakingTaskStatus kind="samples" task={q.samplesTask} restingUntil={restingUntil} />
      <SpeakingTaskStatus kind="voice" task={q.voiceTask} />
      <SpeakingTaskStatus kind="translate" task={q.translateTask} restingUntil={restingUntil} />
      {q.voice ? (
        <p className="text-sm text-muted">
          Voice: <span className="font-medium text-ink">{q.voice.label}</span> · {q.voice.voiceName.split(" - ")[0]}
          {q.voice.files.some((f) => f.stale) ? " · some answers changed since: make the voice again" : ""}
        </p>
      ) : null}
      {voicing ? <VoicePanel q={q} siteId={siteId} onClose={() => setVoicing(false)} onDone={onDone} /> : null}
      {translating ? (
        <TranslatePanel q={q} siteId={siteId} onClose={() => setTranslating(false)} onDone={onDone} />
      ) : null}
      <div role="tablist" aria-label="Sample sets" className="flex gap-2">
        {sets.map((_, i) => {
          const s = setState(q, i);
          const translated = s.locales.filter((l) => !l.stale).length;
          return (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={i === at}
              onClick={() => setAt(i)}
              title={`Voice-over: ${s.voice === "done" ? "done" : s.voice === "stale" ? "out of date" : "not made"} · ${translated} language(s) translated`}
              className="flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-sm font-semibold aria-selected:border-ink aria-selected:bg-ink aria-selected:text-paper"
            >
              Sample {i + 1}
              <span aria-hidden="true" className={`text-xs ${s.voice === "done" ? "" : "opacity-35"}`}>
                🎙
              </span>
              <span aria-hidden="true" className={`text-xs ${translated ? "" : "opacity-35"}`}>
                🌐{translated ? translated : ""}
              </span>
            </button>
          );
        })}
      </div>
      <SetStatus state={setState(q, at)} />
      <div role="tabpanel" aria-label={`Sample ${at + 1}`} className="grid gap-3 md:grid-cols-2">
        {box("Natural", "natural")}
        {box("Academic", "academic")}
      </div>
      <button
        type="button"
        className={`${primary} self-start`}
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await actions.approveSamples(siteId, q.id, sets);
            onDone(
              r.ok
                ? { tone: "good", text: `Sample answers approved (${sets.length} sets).` }
                : { tone: "bad", text: r.message }
            );
          })
        }
      >
        {q.samplesStatus === "APPROVED" ? "Save changes" : `✓ Approve all ${sets.length} sets`}
      </button>
    </div>
  );
}

/** One question: its text (and a part 2 card's prompts), what to do with it, and its sample answers. */
function QuestionCard({
  q,
  siteId,
  restingUntil,
  onDone,
}: {
  q: SpeakingQuestion;
  siteId: string;
  restingUntil: string | null;
  onDone: (notice: Notice) => void;
}) {
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(q.text);
  const [prompts, setPrompts] = useState(q.prompts.join("\n"));
  const [topic, setTopic] = useState(q.topic ?? "");
  const run = (work: () => Promise<{ ok: boolean; message?: string }>, done: string) =>
    start(async () => {
      const r = await work();
      onDone(r.ok ? { tone: "good", text: done } : { tone: "bad", text: r.message ?? "Something went wrong." });
    });
  return (
    <li className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
        <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-accent">{q.level}</span>
        <span className="rounded-full bg-paper px-2.5 py-0.5">{partShort(q.part)}</span>
        {q.topic ? <span className="text-muted">{q.topic}</span> : null}
      </div>
      {editing ? (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Question
            <input className={field} value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          {q.part === "PART_2" ? (
            <label className="flex flex-col gap-1 text-sm font-medium">
              You should say (one prompt per line)
              <textarea rows={4} className={field} value={prompts} onChange={(e) => setPrompts(e.target.value)} />
            </label>
          ) : null}
          <label className="flex flex-col gap-1 text-sm font-medium">
            Topic
            <input className={field} value={topic} onChange={(e) => setTopic(e.target.value)} />
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              className={primary}
              disabled={pending}
              onClick={() =>
                run(async () => {
                  const r = await actions.updateQuestion(
                    siteId,
                    q.id,
                    text,
                    q.part === "PART_2" ? prompts.split("\n") : null,
                    topic
                  );
                  if (r.ok) setEditing(false);
                  return r;
                }, "Saved.")
              }
            >
              Save
            </button>
            <button type="button" className={button} onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div>
          <p className="text-base font-medium text-ink">{q.text}</p>
          {q.prompts.length ? (
            <div className="mt-1 text-sm text-muted">
              You should say:
              <ul className="ml-5 list-disc">
                {q.prompts.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {q.status !== "APPROVED" ? (
          <button
            type="button"
            className={primary}
            disabled={pending}
            onClick={() => run(() => actions.setStatus(siteId, q.id, "APPROVED"), "Approved.")}
          >
            ✓ Approve
          </button>
        ) : null}
        {!editing ? (
          <button type="button" className={button} onClick={() => setEditing(true)}>
            Edit
          </button>
        ) : null}
        {q.status === "APPROVED" ? (
          <button
            type="button"
            className={button}
            disabled={pending}
            onClick={() => run(() => actions.setStatus(siteId, q.id, "ARCHIVED"), "Archived.")}
          >
            Archive
          </button>
        ) : (
          <button
            type="button"
            className={`${button} text-bad`}
            disabled={pending}
            onClick={() => {
              if (!window.confirm("Reject this question? It's deleted, with any sample answers.")) return;
              run(() => actions.deleteQuestion(siteId, q.id), "Rejected.");
            }}
          >
            Reject
          </button>
        )}
      </div>
      <SpeakingHintsPanel q={q} siteId={siteId} onDone={onDone} />
      {q.status === "APPROVED" ? (
        <Samples q={q} siteId={siteId} restingUntil={restingUntil} onDone={onDone} />
      ) : q.samples?.length ? (
        <details className="rounded-xl bg-paper px-3 py-2 text-sm">
          <summary className="cursor-pointer font-semibold">
            Sample answers · {q.samples.length} set{q.samples.length === 1 ? "" : "s"} (approve the question to edit
            them)
          </summary>
          <ol className="mt-2 flex flex-col gap-2">
            {q.samples.map((s, i) => (
              <li key={i}>
                <p className="font-medium">Sample {i + 1}</p>
                <p>
                  <span className="text-muted">Natural: </span>
                  {s.natural.text}
                </p>
                <p>
                  <span className="text-muted">Academic: </span>
                  {s.academic.text}
                </p>
              </li>
            ))}
          </ol>
        </details>
      ) : null}
    </li>
  );
}

/**
 * The Speaking Bank (ADR 0042): ask the local AI (Qwen3-14B) for questions at a level and part, check the drafts,
 * and give approved questions their natural and academic sample answers. Refreshes itself while the AI works.
 */
export function SpeakingBankAdmin({ siteId, initial }: { siteId: string; initial: SpeakingOverview }) {
  const [bank, setBank] = useState(initial);
  const [filter, setFilter] = useState<SpeakingFilter>({ level: null, part: null, status: "DRAFT" });
  const [notice, setNotice] = useState<Notice>(null);
  const [source, setSource] = useState<"ai" | "file">("ai");
  const [pending, start] = useTransition();
  const [form, setForm] = useState({
    level: "B1" as CefrLevel,
    part: "PART_1" as SpeakingPart,
    count: 5,
    topic: "",
    samples: true,
    approve: false,
  });

  const reload = useCallback(
    async (next: SpeakingFilter = filter) => {
      const r = await actions.speakingBank(siteId, next);
      if (r.ok) setBank(r.value);
      else setNotice({ tone: "bad", text: r.message });
    },
    [siteId, filter]
  );
  const working =
    bank.state === "WORKING" ||
    bank.questions.some(
      (q) => q.samplesState === "WORKING" || q.voiceState === "WORKING" || q.translateState === "WORKING"
    );
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => void reload(), 4000);
    return () => clearInterval(timer);
  }, [working, reload]);

  const choose = (change: Partial<SpeakingFilter>) => {
    const next = { ...filter, ...change };
    setFilter(next);
    start(() => reload(next));
  };
  const done = (n: Notice) => {
    setNotice(n);
    start(() => reload());
  };
  const count = (status: WritingQuestionStatus) =>
    bank.counts
      .filter(
        (c) =>
          c.status === status && (!filter.level || c.level === filter.level) && (!filter.part || c.part === filter.part)
      )
      .reduce((n, c) => n + c.count, 0);

  return (
    <div className="flex flex-col gap-6">
      <section
        aria-labelledby="make-heading"
        className="flex flex-col gap-3 rounded-3xl border border-line bg-surface p-5"
      >
        <h2 id="make-heading" className="text-lg font-bold">
          Make questions
        </h2>
        <div role="group" aria-label="How to make them" className="flex flex-wrap gap-2">
          {(["ai", "file"] as const).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={source === s}
              onClick={() => setSource(s)}
              className="rounded-full border border-line px-4 py-1.5 text-sm font-semibold aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-paper"
            >
              {s === "ai" ? "✨ Use the local AI" : "📄 Upload a question pack"}
            </button>
          ))}
        </div>
        {source === "file" ? (
          <SpeakingPackUpload
            siteId={siteId}
            level={form.level}
            part={form.part}
            topic={form.topic}
            onChange={(change) => setForm((f) => ({ ...f, ...change }))}
            onDone={(n, imported) => {
              setNotice(n);
              if (imported) choose({ status: "DRAFT" });
            }}
          />
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 text-sm font-medium">
                Level
                <select
                  className={field}
                  value={form.level}
                  onChange={(e) => setForm({ ...form, level: e.target.value as CefrLevel })}
                >
                  {LEVELS.map((l) => (
                    <option key={l}>{l}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Part
                <select
                  className={field}
                  value={form.part}
                  onChange={(e) => setForm({ ...form, part: e.target.value as SpeakingPart })}
                >
                  {PARTS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                How many
                <select
                  className={field}
                  value={form.count}
                  onChange={(e) => setForm({ ...form, count: Number(e.target.value) })}
                >
                  {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
              <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm font-medium">
                Topic (optional)
                <input
                  className={field}
                  value={form.topic}
                  placeholder="travel, food, technology…"
                  onChange={(e) => setForm({ ...form, topic: e.target.value })}
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.samples}
                  onChange={(e) =>
                    setForm({ ...form, samples: e.target.checked, approve: e.target.checked && form.approve })
                  }
                />
                Make the sample answers when a question is approved
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.approve}
                  disabled={!form.samples}
                  onChange={(e) => setForm({ ...form, approve: e.target.checked })}
                />
                Approve them automatically
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                className={primary}
                disabled={pending || bank.state === "WORKING"}
                onClick={() =>
                  start(async () => {
                    const r = await actions.generateQuestions(siteId, form.level, form.part, form.count, form.topic, {
                      samples: form.samples,
                      approve: form.approve,
                    });
                    setNotice(
                      r.ok
                        ? { tone: "good", text: "The local AI is writing the questions…" }
                        : { tone: "bad", text: r.message }
                    );
                    await reload();
                  })
                }
              >
                ✨ Make questions
              </button>
              {!bank.task && bank.error ? <span className="text-sm text-bad">{bank.error}</span> : null}
            </div>
            <SpeakingTaskStatus kind="questions" task={bank.task} restingUntil={bank.restingUntil} />
          </>
        )}
      </section>

      <div aria-live="polite">
        {notice ? <p className={`text-sm ${notice.tone === "bad" ? "text-bad" : "text-good"}`}>{notice.text}</p> : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Status" className="flex gap-2">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={filter.status === t.id}
              onClick={() => choose({ status: t.id })}
              className="rounded-full border border-line px-4 py-1.5 text-sm font-semibold aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-paper"
            >
              {t.label} ({count(t.id)})
            </button>
          ))}
        </nav>
        <div className="flex gap-2">
          <label className="sr-only" htmlFor="filter-level">
            Level
          </label>
          <select
            id="filter-level"
            className={field}
            value={filter.level ?? ""}
            onChange={(e) => choose({ level: (e.target.value || null) as CefrLevel | null })}
          >
            <option value="">Level: All</option>
            {LEVELS.map((l) => (
              <option key={l} value={l}>
                Level: {l}
              </option>
            ))}
          </select>
          <label className="sr-only" htmlFor="filter-part">
            Part
          </label>
          <select
            id="filter-part"
            className={field}
            value={filter.part ?? ""}
            onChange={(e) => choose({ part: (e.target.value || null) as SpeakingPart | null })}
          >
            <option value="">Part: All</option>
            {PARTS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.short}
              </option>
            ))}
          </select>
        </div>
      </div>

      {bank.questions.length ? (
        <ul aria-label="Questions" className="flex flex-col gap-3">
          {bank.questions.map((q) => (
            <QuestionCard key={q.id} q={q} siteId={siteId} restingUntil={bank.restingUntil ?? null} onDone={done} />
          ))}
        </ul>
      ) : (
        <p className="rounded-3xl border border-dashed border-line p-8 text-center text-muted">
          {filter.status === "DRAFT"
            ? "No drafts to check. Make some questions above."
            : filter.status === "APPROVED"
              ? "No approved questions here yet."
              : "Nothing archived."}
        </p>
      )}
    </div>
  );
}
