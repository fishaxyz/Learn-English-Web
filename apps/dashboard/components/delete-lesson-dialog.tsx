"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { deleteLesson } from "../app/(editor)/lessons/[id]/actions";

/** What a published lesson's deletion asks to be typed, so it can't be confirmed by a stray click. */
export const CONFIRM_WORD = "DELETE";

/**
 * Confirms deleting a lesson for good (ADR 0040), as a modal (the browser's own dialog: focus stays inside, Esc
 * closes it). A lesson that was ever published also asks for "DELETE" to be typed, and says what learners lose.
 * Opened while `lesson` is set; `onClose` hears whether it was deleted.
 */
export function DeleteLessonDialog({
  lesson,
  onClose,
}: {
  lesson: { id: string; title: string; live: boolean; everPublished: boolean } | null;
  onClose: (deleted: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const titleId = useId();
  const inputId = useId();

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (lesson && !d.open) {
      setTyped("");
      setError(null);
      d.showModal();
    } else if (!lesson && d.open) d.close();
  }, [lesson]);

  const needsWord = !!lesson?.everPublished;
  const ready = !needsWord || typed.trim() === CONFIRM_WORD;

  function confirm() {
    if (!lesson || !ready) return;
    startTransition(async () => {
      const result = await deleteLesson(lesson.id, lesson.everPublished);
      if (!result.ok) return void setError(result.message);
      onClose(true);
    });
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      // Esc, or a click on the dimmed backdrop, cancels (not while the delete is under way).
      onCancel={(e) => {
        e.preventDefault();
        if (!pending) onClose(false);
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !pending) onClose(false);
      }}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-3xl border border-line bg-surface p-0 text-ink shadow-2xl backdrop:bg-black/40"
    >
      {lesson ? (
        <form
          method="dialog"
          className="flex flex-col gap-4 p-6"
          onSubmit={(e) => {
            e.preventDefault();
            confirm();
          }}
        >
          <h2 id={titleId} className="text-xl font-bold">
            Delete “{lesson.title}” for good?
          </h2>
          {lesson.live ? (
            <p className="rounded-2xl border border-bad bg-bad-soft px-4 py-3 text-sm text-bad">
              <strong>This lesson is live on the website.</strong> Learners lose it straight away, and its link stops
              working.
            </p>
          ) : lesson.everPublished ? (
            <p className="rounded-2xl border border-bad bg-bad-soft px-4 py-3 text-sm text-bad">
              This lesson was published before (it&apos;s archived now). Every published version goes too.
            </p>
          ) : null}
          <p className="text-sm text-muted">
            Its script, vocabulary, questions, translations, grammar colours and voice-overs are all deleted, with every
            version. <strong className="text-ink">This can&apos;t be undone.</strong>
          </p>
          {needsWord ? (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={inputId} className="text-sm">
                Type <strong className="font-mono">{CONFIRM_WORD}</strong> to confirm
              </label>
              <input
                id={inputId}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
                autoFocus
                spellCheck={false}
                className="rounded-xl border border-line bg-paper px-3 py-2 font-mono text-sm focus-visible:outline-2 focus-visible:outline-bad"
              />
            </div>
          ) : null}
          <div aria-live="polite">{error ? <p className="text-sm text-bad">{error}</p> : null}</div>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              autoFocus={!needsWord}
              disabled={pending}
              onClick={() => onClose(false)}
              className="rounded-full border border-line px-4 py-2 text-sm hover:border-accent disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!ready || pending}
              className="rounded-full bg-bad px-4 py-2 text-sm font-semibold text-surface hover:opacity-90 disabled:opacity-40"
            >
              {pending ? "Deleting…" : "Delete for good"}
            </button>
          </div>
        </form>
      ) : null}
    </dialog>
  );
}
