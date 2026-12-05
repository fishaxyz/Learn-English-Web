"use client";

import type { DraftChunkTranslationsFieldsFragment } from "@english/graphql";
import { ROLES, type Role } from "@english/ui";
import { useCallback, useEffect, useState, useTransition } from "react";
import * as actions from "../app/(editor)/lessons/[id]/actions";
import { Working } from "./working";

/** The languages chunk translations are made in for now (ADR 0021); the others follow later. */
export const CHUNK_LOCALES = ["vi", "fr", "de"];
const empty = (locale: string): DraftChunkTranslationsFieldsFragment => ({
  locale,
  state: "IDLE",
  usedLanguageModel: null,
  unanalysed: 0,
  sentences: [],
});

type Sentence = DraftChunkTranslationsFieldsFragment["sentences"][number];

/**
 * Chunk-by-chunk translations (ADR 0021): each analysed sentence's chunks (from Analysis Mode) with their own
 * translations, which learners see beneath each chunk ("Chunk by chunk" display). The local AI drafts them; editors
 * check, edit and approve. Shown under the sentence translations, for the languages it's made in.
 */
export function ChunkTranslationsPanel({
  resourceId,
  localizationId,
  lockVersion,
  locale,
  name,
  editable,
  saved,
  ensureSaved,
}: {
  resourceId: string;
  localizationId: string;
  lockVersion: number;
  locale: string;
  name: string;
  editable: boolean;
  saved: boolean;
  ensureSaved: () => Promise<boolean>;
}) {
  const [data, setData] = useState(() => empty(locale));
  const [edits, setEdits] = useState<Record<string, string[]>>({});
  const [message, setMessage] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [pending, start] = useTransition();

  const refresh = useCallback(async () => {
    const r = await actions.draftChunkTranslations(resourceId, locale);
    if (r.ok) setData(r.chunks);
    else setMessage({ tone: "bad", text: r.message });
  }, [resourceId, locale]);

  useEffect(() => {
    let live = true;
    void actions.draftChunkTranslations(resourceId, locale).then((r) => {
      if (live && r.ok) setData(r.chunks);
    });
    return () => {
      live = false;
    };
  }, [lockVersion, resourceId, locale]);

  useEffect(() => {
    if (data.state !== "WORKING") return;
    const timer = setInterval(() => void refresh(), 4000);
    return () => clearInterval(timer);
  }, [data.state, refresh]);

  const textsOf = (s: Sentence) => (s.translationId && edits[s.translationId]) || s.chunks.map((c) => c.text ?? "");
  const missing = data.sentences.filter((s) => !s.translationId).length;
  const drafts = data.sentences.filter((s) => s.status === "DRAFT");
  const approved = data.sentences.filter((s) => s.status === "APPROVED").length;
  const unsure = data.sentences.reduce((n, s) => n + s.chunks.filter((c) => c.unsure).length, 0);
  const canAct = editable && saved && !pending && data.state !== "WORKING";

  function draftIt(redo: boolean) {
    start(async () => {
      if (!(await ensureSaved())) return;
      const r = await actions.startChunkTranslations(localizationId, locale, redo);
      setMessage(r.ok ? null : { tone: "bad", text: r.message ?? "Something went wrong." });
      await refresh();
    });
  }

  function approve(sentences: Sentence[]) {
    const items = sentences.flatMap((s) => (s.translationId ? [{ id: s.translationId, texts: textsOf(s) }] : []));
    if (!items.length) return;
    if (items.some((i) => i.texts.some((t) => !t.trim()))) {
      setMessage({ tone: "bad", text: "Every chunk needs its translation." });
      return;
    }
    start(async () => {
      const r = await actions.approveChunkTranslations(localizationId, locale, items);
      if (!r.ok) return setMessage({ tone: "bad", text: r.message });
      const done = new Set(items.map((i) => i.id));
      setEdits((now) => Object.fromEntries(Object.entries(now).filter(([id]) => !done.has(id))));
      setMessage({ tone: "good", text: `Approved ${r.count} sentence${r.count === 1 ? "" : "s"}.` });
      await refresh();
    });
  }

  const button = "rounded-full px-3 py-1 text-sm font-semibold disabled:opacity-50";
  return (
    <section aria-label="Chunk by chunk" className="flex flex-col gap-3 rounded-2xl border border-line bg-paper p-4">
      <div className="flex flex-col gap-1">
        <h3 className="font-semibold">Chunk by chunk · {name}</h3>
        <p className="text-sm text-muted">
          Each sentence&apos;s chunks from Analysis Mode, each with its own translation: learners see it beneath the
          chunk (the &ldquo;Chunk by chunk&rdquo; display). The local AI drafts them; check and approve.
        </p>
      </div>
      {data.unanalysed ? (
        <p className="text-sm text-muted">
          {data.unanalysed} sentence{data.unanalysed === 1 ? " has" : "s have"} no approved analysis yet: approve
          {data.unanalysed === 1 ? " it" : " them"} in Analysis Mode to translate{" "}
          {data.unanalysed === 1 ? "its" : "their"} chunks.
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {editable && data.state !== "WORKING" ? (
          <>
            {missing || !data.sentences.length ? (
              <button
                type="button"
                onClick={() => draftIt(false)}
                // Always pressable: the analysis may have been approved since this list was loaded; the API says
                // when nothing is analysed yet.
                disabled={pending}
                className={`${button} bg-accent text-on-accent hover:bg-accent-strong`}
              >
                {pending
                  ? "Starting…"
                  : approved || drafts.length
                    ? `Translate the rest (${missing})`
                    : "Translate chunks"}
              </button>
            ) : null}
            {drafts.length ? (
              <>
                <button
                  type="button"
                  onClick={() => draftIt(true)}
                  disabled={pending}
                  className={`${button} border border-line bg-surface hover:border-accent`}
                >
                  Translate drafts again
                </button>
                <button
                  type="button"
                  onClick={() => approve(drafts)}
                  disabled={!canAct}
                  className={`${button} bg-accent text-on-accent hover:bg-accent-strong`}
                >
                  ✓ Approve all chunk drafts ({drafts.length})
                </button>
              </>
            ) : null}
          </>
        ) : null}
        {data.sentences.length ? (
          <span className="ml-auto text-sm text-muted" aria-live="polite">
            {approved} approved · {drafts.length} to check · {missing} not translated
          </span>
        ) : null}
        {unsure ? (
          <span className="w-full text-sm text-on-pastel">
            {unsure} chunk{unsure === 1 ? "" : "s"} worth a look: the aligner wasn&apos;t sure of{" "}
            {unsure === 1 ? "it" : "them"}.
          </span>
        ) : null}
      </div>
      {data.state === "WORKING" ? (
        <Working
          label="Translating chunks…"
          note="The local AI translates a few sentences at a time. You can keep working."
          rows={1}
        />
      ) : null}
      {data.state === "DONE" && data.usedLanguageModel === false ? (
        <p className="text-sm text-bad">
          The local AI wasn&apos;t running, so nothing was translated. Start it and try again.
        </p>
      ) : null}
      {message ? (
        <p role="status" className={`text-sm ${message.tone === "bad" ? "text-bad" : "text-good"}`}>
          {message.text}
        </p>
      ) : null}

      {approved || drafts.length ? (
        <ol className="flex flex-col gap-2">
          {data.sentences
            .filter((s) => s.translationId)
            .map((s) => {
              const texts = textsOf(s);
              const id = s.translationId ?? "";
              const edited = !!edits[id];
              return (
                <li
                  key={`${s.blockId}:${s.start}`}
                  aria-label={`Chunks of: ${s.source}`}
                  className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-3"
                >
                  <div className="flex flex-wrap items-end gap-2">
                    {s.chunks.map((c, i) => {
                      const role = ROLES[c.role as Role];
                      return (
                        <label key={c.start} className="flex min-w-24 flex-col gap-1">
                          <span className={`rounded-md px-1.5 text-sm ${role.mark}`}>
                            <sup className={`mr-0.5 font-bold ${role.letter}`}>{c.role}</sup>
                            {c.source}
                          </span>
                          {/* The chunk aligner wasn't sure of this piece (ADR 0037). */}
                          {c.unsure && !edited ? (
                            <span className="self-start rounded-md bg-sun px-1.5 text-xs font-semibold text-on-pastel">
                              Worth a look
                            </span>
                          ) : null}
                          <input
                            lang={locale}
                            aria-label={`${name} for “${c.source}”`}
                            placeholder="—"
                            value={texts[i] ?? ""}
                            disabled={!editable || pending}
                            onChange={(e) =>
                              setEdits((now) => {
                                const next = [...(now[id] ?? s.chunks.map((x) => x.text ?? ""))];
                                next[i] = e.target.value;
                                return { ...now, [id]: next };
                              })
                            }
                            className="rounded-lg border border-line bg-paper px-2 py-1 text-sm"
                            style={{ width: `${Math.max(6, (texts[i] ?? "").length + 2)}ch` }}
                          />
                        </label>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                        edited
                          ? "bg-sun text-on-pastel"
                          : s.status === "APPROVED"
                            ? "bg-good-soft text-good"
                            : "bg-sky text-on-pastel"
                      }`}
                    >
                      {edited
                        ? "Edited"
                        : s.status === "APPROVED"
                          ? s.autoApproved
                            ? "Auto-approved"
                            : "Approved"
                          : "Draft"}
                    </span>
                    {editable && (s.status === "DRAFT" || edited) ? (
                      <button
                        type="button"
                        aria-label={`Approve the chunks of “${s.source}”`}
                        disabled={!canAct}
                        onClick={() => approve([s])}
                        className={`${button} bg-accent text-on-accent hover:bg-accent-strong`}
                      >
                        ✓ Approve
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
        </ol>
      ) : null}
    </section>
  );
}
