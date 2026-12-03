"use client";

import type { WritingHintsInput, WritingQuestionStatus, WritingSamplesInput } from "@english/graphql";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useTransition } from "react";
import * as actions from "../app/(editor)/writing-bank/actions";
import type { BankQuestion } from "../app/(editor)/writing-bank/actions";
import { autoSummary, CoolingDown, LANGUAGE_NAMES, LooksLike } from "./writing-bank";
import { Working } from "./working";

const pill =
  "rounded-full border border-line bg-surface px-4 py-1.5 text-sm font-semibold hover:border-accent aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-on-accent aria-selected:border-accent aria-selected:bg-accent aria-selected:text-on-accent aria-checked:border-accent aria-checked:bg-accent aria-checked:text-on-accent";
const secondary =
  "rounded-full border border-line bg-surface px-4 py-2 text-sm font-semibold hover:border-accent disabled:opacity-50";
const primary =
  "rounded-full bg-accent px-5 py-2 font-semibold text-on-accent hover:bg-accent-strong disabled:opacity-50";
const field = "rounded-xl border border-line bg-paper px-3 py-2 text-sm";
const card = "flex flex-col gap-4 rounded-3xl border border-line bg-surface p-5 shadow-soft";

const STATUS_LABEL: Record<WritingQuestionStatus, string> = {
  DRAFT: "To check",
  APPROVED: "Approved",
  ARCHIVED: "Archived",
};
const FAILED = "The local AI couldn't make them. Check it's running, then try again.";

type Message = { tone: "good" | "bad"; text: string } | null;

function Badge({ status }: { status: "DRAFT" | "APPROVED" | null | undefined }) {
  if (!status) return null;
  return (
    <span
      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${status === "APPROVED" ? "bg-pink text-on-pastel" : "bg-sun text-on-pastel"}`}
    >
      {status === "APPROVED" ? "Approved" : "To check"}
    </span>
  );
}

/**
 * One Writing Bank question (ADR 0027): edit it and decide on it; once approved, ask the local AI for its hints
 * (a language at a time) and its natural and academic sample answers, then edit and approve them.
 */
export function WritingBankQuestionEditor({ siteId, initial }: { siteId: string; initial: BankQuestion }) {
  const router = useRouter();
  const [q, setQ] = useState(initial);
  const [text, setText] = useState(initial.text);
  const [topic, setTopic] = useState(initial.topic ?? "");
  const [locale, setLocale] = useState("vi");
  const [message, setMessage] = useState<Message>(null);
  const [pending, start] = useTransition();

  const refresh = useCallback(async () => {
    const r = await actions.bankQuestion(siteId, q.id);
    if (r.ok && r.value) setQ(r.value);
  }, [siteId, q.id]);

  const working = q.samplesState === "WORKING" || q.hints.some((h) => h.state === "WORKING");
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => void refresh(), 4000);
    return () => clearInterval(timer);
  }, [working, refresh]);

  /** Runs an action; a returned question replaces the one shown. */
  function act(run: () => Promise<{ ok: true; value: unknown } | { ok: false; message: string }>, done: string) {
    setMessage(null);
    start(async () => {
      const r = await run();
      if (!r.ok) {
        setMessage({ tone: "bad", text: r.message });
        return;
      }
      if (r.value && typeof r.value === "object") setQ(r.value as BankQuestion);
      else await refresh();
      setMessage({ tone: "good", text: done });
    });
  }

  function reject() {
    if (!window.confirm("Delete this question, with its hints and sample answers?")) return;
    start(async () => {
      const r = await actions.deleteQuestion(siteId, q.id);
      if (r.ok) router.push("/writing-bank");
      else setMessage({ tone: "bad", text: r.message });
    });
  }

  const approved = q.status === "APPROVED";
  const hints = q.hints.find((h) => h.locale === locale) ?? { locale, state: "IDLE", status: null, hints: null };
  const changed = text !== q.text || topic !== (q.topic ?? "");

  return (
    <div className="flex flex-col gap-6">
      <CoolingDown until={q.restingUntil ?? null} />
      <section aria-label="Question" className={card}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-sky px-2.5 py-0.5 text-xs font-bold text-on-pastel">{q.level}</span>
          <span
            data-testid="question-status"
            className="rounded-full bg-line/60 px-2.5 py-0.5 text-xs font-semibold text-ink"
          >
            {STATUS_LABEL[q.status]}
          </span>
        </div>
        {q.similarTo ? <LooksLike similar={q.similarTo} /> : null}
        {q.auto ? (
          <p className="text-xs text-muted">
            {q.status === "APPROVED" ? "Made on approval" : "On approval"}: {autoSummary(q.auto)}
          </p>
        ) : null}
        <label className="flex flex-col gap-1 text-sm font-medium">
          Question
          <textarea
            value={text}
            maxLength={300}
            onChange={(e) => setText(e.target.value)}
            className={`${field} min-h-20 text-lg font-semibold`}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Topic (optional)
          <input value={topic} maxLength={60} onChange={(e) => setTopic(e.target.value)} className={field} />
        </label>
        {changed && (q.hints.some((h) => h.hints) || q.samples) ? (
          <p className="text-sm text-muted">
            Its hints and sample answers were made for the old wording: check they still fit, or make them again.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={pending || !changed}
            className={secondary}
            onClick={() => act(() => actions.updateQuestion(siteId, q.id, text, topic), "Saved.")}
          >
            Save changes
          </button>
          {q.status !== "APPROVED" ? (
            <button
              type="button"
              disabled={pending}
              className={primary}
              onClick={() => act(() => actions.setQuestionStatus(siteId, q.id, "APPROVED"), "Approved.")}
            >
              Approve question
            </button>
          ) : (
            <button
              type="button"
              disabled={pending}
              className={secondary}
              onClick={() => act(() => actions.setQuestionStatus(siteId, q.id, "ARCHIVED"), "Archived.")}
            >
              Archive
            </button>
          )}
          {q.status === "APPROVED" ? (
            <button
              type="button"
              disabled={pending}
              className={secondary}
              onClick={() => act(() => actions.setQuestionStatus(siteId, q.id, "DRAFT"), "Back in the drafts.")}
            >
              Back to drafts
            </button>
          ) : (
            <button
              type="button"
              disabled={pending}
              className={`${secondary} hover:border-bad hover:text-bad`}
              onClick={reject}
            >
              Reject
            </button>
          )}
        </div>
      </section>

      {message ? (
        <p role="status" className={`text-sm ${message.tone === "bad" ? "text-bad" : "text-good"}`}>
          {message.text}
        </p>
      ) : null}

      {!approved ? (
        <p className="rounded-2xl bg-sun/40 px-4 py-3 text-sm">
          Approve the question first, then make its hints and sample answers here.
        </p>
      ) : (
        <>
          <section aria-label="Hints" className={card}>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="mr-auto text-lg font-extrabold">💡 Hints</h2>
              <div role="tablist" aria-label="Hint language" className="flex flex-wrap gap-1.5">
                {q.hints.map((h) => (
                  <button
                    key={h.locale}
                    type="button"
                    role="tab"
                    aria-selected={locale === h.locale}
                    onClick={() => setLocale(h.locale)}
                    className={pill}
                  >
                    {LANGUAGE_NAMES[h.locale] ?? h.locale}
                    {h.status === "APPROVED" ? " ✓" : h.status === "DRAFT" ? " •" : ""}
                  </button>
                ))}
              </div>
            </div>
            <p className="text-sm text-muted">
              Ideas, useful words and sentence structures with translations, and a way to start. Learners reading in{" "}
              {LANGUAGE_NAMES[hints.locale]} get approved ones at once; without them the website writes hints live.
            </p>
            {hints.state === "WORKING" ? (
              <Working
                label={`The local AI is writing hints in ${LANGUAGE_NAMES[hints.locale]}…`}
                note="Usually under a minute on this computer. You can leave this page."
                rows={3}
              />
            ) : (
              <>
                {hints.state === "FAILED" ? <p className="text-sm text-bad">{FAILED}</p> : null}
                {hints.hints ? (
                  <HintsEditor
                    key={`${hints.locale}:${JSON.stringify(hints.hints)}`}
                    initial={hints.hints}
                    status={hints.status}
                    pending={pending}
                    onApprove={(value) =>
                      act(() => actions.approveHints(siteId, q.id, hints.locale, value), "Hints approved.")
                    }
                  />
                ) : (
                  <p className="text-sm">No hints in {LANGUAGE_NAMES[hints.locale]} yet.</p>
                )}
                <button
                  type="button"
                  disabled={pending}
                  className={`${hints.hints ? secondary : primary} self-start`}
                  onClick={() =>
                    act(() => actions.generateHints(siteId, q.id, hints.locale), "The local AI is writing hints.")
                  }
                >
                  {hints.hints ? "✨ Make them again" : `✨ Make hints in ${LANGUAGE_NAMES[hints.locale]}`}
                </button>
                {hints.hints && hints.status === "APPROVED" ? (
                  <p className="text-xs text-muted">Making them again replaces these until you approve the new ones.</p>
                ) : null}
              </>
            )}
          </section>

          <section aria-label="Sample answers" className={card}>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="mr-auto text-lg font-extrabold">📝 Sample answers</h2>
              <Badge status={q.samplesStatus} />
            </div>
            <p className="text-sm text-muted">
              A natural answer and an academic one, for learners to compare with their own after writing.
            </p>
            {q.samplesState === "WORKING" ? (
              <Working
                label="The local AI is writing sample answers…"
                note="About a minute on this computer. You can leave this page."
                rows={2}
              />
            ) : (
              <>
                {q.samplesState === "FAILED" ? <p className="text-sm text-bad">{FAILED}</p> : null}
                {q.samples ? (
                  <SamplesEditor
                    key={JSON.stringify(q.samples)}
                    initial={q.samples}
                    status={q.samplesStatus}
                    pending={pending}
                    onApprove={(value) =>
                      act(() => actions.approveSamples(siteId, q.id, value), "Sample answers approved.")
                    }
                  />
                ) : (
                  <p className="text-sm">No sample answers yet.</p>
                )}
                <button
                  type="button"
                  disabled={pending}
                  className={`${q.samples ? secondary : primary} self-start`}
                  onClick={() =>
                    act(() => actions.generateSamples(siteId, q.id), "The local AI is writing sample answers.")
                  }
                >
                  {q.samples ? "✨ Make them again" : "✨ Make sample answers"}
                </button>
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}

const rowsOf = (n: number) => Math.max(2, Math.ceil(n / 80));

/** The hints as a form: ideas, words, structures and starter, each with its translation; empty rows are dropped. */
function HintsEditor({
  initial,
  status,
  pending,
  onApprove,
}: {
  initial: WritingHintsInput;
  status: "DRAFT" | "APPROVED" | null | undefined;
  pending: boolean;
  onApprove: (value: WritingHintsInput) => void;
}) {
  const [h, setH] = useState<WritingHintsInput>(initial);
  const [ideas, setIdeas] = useState(initial.ideas.join("\n"));
  const set = <K extends keyof WritingHintsInput>(key: K, value: WritingHintsInput[K]) => setH({ ...h, [key]: value });
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Badge status={status} />
      </div>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Ideas to think about (one a line)
        <textarea value={ideas} onChange={(e) => setIdeas(e.target.value)} rows={3} className={field} />
      </label>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Useful words and phrases</legend>
        {h.words.map((w, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-2">
            <input
              aria-label={`Word ${i + 1}`}
              value={w.text}
              onChange={(e) =>
                set(
                  "words",
                  h.words.map((x, j) => (j === i ? { ...x, text: e.target.value } : x))
                )
              }
              className={field}
            />
            <input
              aria-label={`Word ${i + 1} translation`}
              value={w.translation}
              onChange={(e) =>
                set(
                  "words",
                  h.words.map((x, j) => (j === i ? { ...x, translation: e.target.value } : x))
                )
              }
              className={field}
            />
          </div>
        ))}
        <button
          type="button"
          className="self-start text-sm font-semibold text-accent hover:underline"
          onClick={() => set("words", [...h.words, { text: "", translation: "" }])}
        >
          + Add a word
        </button>
      </fieldset>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-medium">Impressive sentence structures</legend>
        {h.structures.map((s, i) => (
          <div key={i} className="grid gap-2 rounded-2xl border border-line p-3">
            {(["pattern", "example", "translation"] as const).map((k) => (
              <input
                key={k}
                aria-label={`Structure ${i + 1} ${k}`}
                placeholder={k}
                value={s[k]}
                onChange={(e) =>
                  set(
                    "structures",
                    h.structures.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x))
                  )
                }
                className={`${field} ${k === "pattern" ? "font-semibold" : ""}`}
              />
            ))}
          </div>
        ))}
        <button
          type="button"
          className="self-start text-sm font-semibold text-accent hover:underline"
          onClick={() => set("structures", [...h.structures, { pattern: "", example: "", translation: "" }])}
        >
          + Add a structure
        </button>
      </fieldset>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Starter
          <input
            value={h.starter.text}
            onChange={(e) => set("starter", { ...h.starter, text: e.target.value })}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Starter translation
          <input
            value={h.starter.translation}
            onChange={(e) => set("starter", { ...h.starter, translation: e.target.value })}
            className={field}
          />
        </label>
      </div>
      <button
        type="button"
        disabled={pending}
        className={`${primary} self-start`}
        onClick={() => onApprove({ ...h, ideas: ideas.split("\n") })}
      >
        {status === "APPROVED" ? "Save approved hints" : "Approve hints"}
      </button>
    </div>
  );
}

function SamplesEditor({
  initial,
  status,
  pending,
  onApprove,
}: {
  initial: WritingSamplesInput;
  status: "DRAFT" | "APPROVED" | null | undefined;
  pending: boolean;
  onApprove: (value: WritingSamplesInput) => void;
}) {
  const [s, setS] = useState<WritingSamplesInput>({
    natural: { text: initial.natural.text, note: initial.natural.note },
    academic: { text: initial.academic.text, note: initial.academic.note },
  });
  const words = (t: string) => t.split(/\s+/).filter(Boolean).length;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 lg:grid-cols-2">
        {(["natural", "academic"] as const).map((k) => (
          <div key={k} className="flex flex-col gap-2">
            <label className="flex flex-col gap-1 text-sm font-medium">
              <span>
                {k === "natural" ? "Natural answer" : "Academic answer"}{" "}
                <span className="text-xs text-muted">· {words(s[k].text)} words</span>
              </span>
              <textarea
                value={s[k].text}
                rows={rowsOf(s[k].text.length) + 2}
                onChange={(e) => setS({ ...s, [k]: { ...s[k], text: e.target.value } })}
                className={field}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              What makes it {k}
              <input
                value={s[k].note}
                onChange={(e) => setS({ ...s, [k]: { ...s[k], note: e.target.value } })}
                className={field}
              />
            </label>
          </div>
        ))}
      </div>
      <button type="button" disabled={pending} className={`${primary} self-start`} onClick={() => onApprove(s)}>
        {status === "APPROVED" ? "Save approved answers" : "Approve sample answers"}
      </button>
    </div>
  );
}
