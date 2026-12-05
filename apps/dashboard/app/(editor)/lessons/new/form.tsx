"use client";

import type { JSONContent } from "@tiptap/core";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { countWords, field, ScriptFields, type ScriptValues, type Topic } from "../../../../components/lesson-parts";
import { LessonStepper, StepPanel } from "../../../../components/lesson-steps";
import { createLesson, slugStatus } from "./actions";
import { TranslationChoice } from "../../../../components/translation-choice";

/** "My First Lesson!" → "my-first-lesson". Editors can still change it before creating. */
export const slugify = (title: string) =>
  title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * A new reading, step 1 of 4 (ADR 0030): the script. Choosing the script file fills in the title, the summary and
 * the paragraphs; saving creates the draft and opens the next step, Vocabulary.
 */
export function NewLessonForm({
  site,
  siteName,
  topics,
}: {
  site: { id: string; domain: string };
  siteName: string;
  topics: Topic[];
}) {
  const [script, setScript] = useState<ScriptValues>({ title: "", summary: "", level: "", topicSlugs: [] });
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [body, setBody] = useState<JSONContent | null>(null);
  const [words, setWords] = useState(0);
  // The translation languages (ADR 0034): made automatically once the lesson is saved.
  const [languages, setLanguages] = useState<string[]>(["vi"]);
  const [error, setError] = useState<string | null>(null);
  // Whether the web address is free, checked while typing (and fixed by itself when it came from the title).
  const [slugCheck, setSlugCheck] = useState<{ slug: string; taken: boolean; suggestion: string | null } | null>(null);
  useEffect(() => {
    if (!SLUG.test(slug)) return;
    let live = true;
    const timer = setTimeout(() => {
      void slugStatus(site.id, slug).then((r) => {
        if (!live) return;
        if (r.taken && r.suggestion && !slugEdited) setSlug(r.suggestion);
        else setSlugCheck({ slug, ...r });
      });
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [slug, slugEdited, site.id]);
  const slugTaken = slugCheck?.slug === slug && slugCheck.taken;
  const [pending, start] = useTransition();

  const problem = !script.title.trim()
    ? "Give the lesson a title (or choose the script file)."
    : !SLUG.test(slug)
      ? "Give it a web address: lowercase words joined by hyphens."
      : slugTaken
        ? "That web address is already used by another lesson: choose another."
        : null;
  const summary = words ? `${plural(words, "word")} · ${script.level || "no level yet"}` : "No text yet";

  /** Saves the lesson as a draft, then opens its next step (Vocabulary). */
  function create(apply = false) {
    if (problem) return;
    setError(null);
    start(async () => {
      const r = await createLesson(
        {
          siteId: site.id,
          slug,
          ...script,
          // Plain JSON: Tiptap's attribute objects aren't plain, and React can't send them to a server action as-is.
          body: body ? (JSON.parse(JSON.stringify(body)) as unknown) : null,
          autoSlug: !slugEdited,
          translationLocales: languages as ("vi" | "fr" | "de")[],
        },
        apply
      );
      setError(r.message); // only returned when creating failed; success opens the lesson
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href={`/lessons?site=${site.id}`} className="text-sm text-accent hover:underline">
          ← Reading Library
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-4xl font-extrabold tracking-tight">New reading</h1>
          <span className="rounded-full bg-line/70 px-2.5 py-0.5 text-xs font-semibold">Not saved</span>
        </div>
        <p className="text-sm text-muted">{siteName}</p>
      </div>
      <div className="flex max-w-5xl flex-col gap-4">
        <LessonStepper
          current="script"
          locked
          onStep={() => undefined}
          states={{
            script: words ? "working" : "todo",
            vocabulary: "todo",
            questions: "todo",
            publish: "todo",
          }}
        />
        <StepPanel
          id="script"
          current="script"
          summary={summary}
          state={words ? "working" : "todo"}
          nav={
            <div className="flex flex-wrap items-center gap-3 border-b border-line pb-4">
              <p className={`text-sm ${error ? "text-bad" : "text-muted"}`} role={error ? "alert" : undefined}>
                {error ?? problem ?? "Saved as a draft: nothing goes on the site until it's published."}
              </p>
              <button
                type="button"
                onClick={() => create()}
                disabled={pending || !!problem}
                title={problem ?? undefined}
                className="ml-auto rounded-full bg-accent px-5 py-2 font-semibold text-on-accent hover:bg-accent-strong disabled:opacity-50"
              >
                {pending ? "Saving…" : "Save and continue: Vocabulary →"}
              </button>
            </div>
          }
        >
          <ScriptFields
            values={script}
            onChange={(next) => {
              setScript(next);
              if (!slugEdited) setSlug(slugify(next.title));
            }}
            topics={topics}
            editable
            site={site}
            initialBody={null}
            onBody={(doc) => {
              setBody(doc);
              setWords(countWords(doc));
            }}
            onSenseChosen={() => undefined}
            afterUpload={
              <TranslationChoice
                value={languages}
                onChange={setLanguages}
                editable
                onApply={() => create(true)}
                applying={pending}
                applyBlocked={problem}
                applyNote="Apply saves the lesson as a draft, then starts."
                message={error}
              />
            }
            addressField={
              <div className="flex flex-col gap-1.5">
                <label htmlFor="slug" className="font-medium">
                  Web address
                </label>
                <div className="flex items-center gap-1 text-sm text-muted">
                  <span>/reading/</span>
                  <input
                    id="slug"
                    required
                    maxLength={120}
                    pattern="[a-z0-9]+(-[a-z0-9]+)*"
                    value={slug}
                    aria-describedby="slug-help"
                    className={`${field} flex-1 font-mono text-ink`}
                    onChange={(e) => {
                      setSlug(e.target.value);
                      setSlugEdited(true);
                    }}
                  />
                </div>
                {slugTaken ? (
                  <p id="slug-help" role="alert" className="flex flex-wrap items-center gap-2 text-sm text-bad">
                    This web address is already used by another lesson.
                    {slugCheck?.suggestion ? (
                      <button
                        type="button"
                        onClick={() => setSlug(slugCheck.suggestion ?? slug)}
                        className="rounded-full border border-bad px-3 py-0.5 font-medium hover:bg-bad-soft"
                      >
                        Use {slugCheck.suggestion}
                      </button>
                    ) : null}
                  </p>
                ) : (
                  <p id="slug-help" className="text-sm text-muted">
                    Lowercase words joined by hyphens. It can&apos;t be changed after publishing.
                  </p>
                )}
              </div>
            }
          />
        </StepPanel>
      </div>
    </div>
  );
}
