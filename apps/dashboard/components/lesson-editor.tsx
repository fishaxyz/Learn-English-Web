"use client";

import type {
  LexicalItemFieldsFragment,
  QuestionSuggestionsFieldsFragment,
  SuggestionsFieldsFragment,
} from "@english/graphql";
import type { CefrLevel, EditorialLessonQuery, EditorialSummaryFragment, SenseCardFragment } from "@english/graphql";
import type { JSONContent } from "@tiptap/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import * as actions from "../app/(editor)/lessons/[id]/actions";
import { fromPayload, toPayload, type EditorSet } from "../lib/exercises";
import { voiceText } from "../lib/voice-text";
import { EditorSection, type SectionState } from "./editor-section";
import { ExercisesEditor } from "./exercises-editor";
import {
  countWords,
  keyIds,
  linkedIds,
  ScriptFields,
  SECTION_IDS,
  sectionStates,
  VocabularyList,
  type ScriptValues,
} from "./lesson-parts";
import { LessonStepper, StepNav, StepPanel, stepTitle, type StepId } from "./lesson-steps";
import { QuestionSuggestions } from "./question-suggestions";
import { emptyTranslations, translationSummary, TranslationsPanel } from "./translations-panel";
import { AnalysisPanel, analysisSummary, emptyAnalysis } from "./analysis-panel";
import { lexicalCounts, LexicalItemsPanel } from "./lexical-items-panel";
import { VocabularySuggestions } from "./vocabulary-suggestions";
import { VoiceoverPanel } from "./voiceover-panel";

type Lesson = NonNullable<EditorialLessonQuery["editorialResource"]>;
type Localization = Lesson["localizations"][number];
type Role = "OWNER" | "ADMIN" | "EDITOR" | "REVIEWER" | "VIEWER";

const canWrite = (r: Role | undefined) => r === "OWNER" || r === "ADMIN" || r === "EDITOR";
const canReview = (r: Role | undefined) => r === "OWNER" || r === "ADMIN" || r === "REVIEWER";
const canPublishNow = (r: Role | undefined) => r === "OWNER" || r === "ADMIN";

/** Paragraphs with text in a saved document (the local AI reads one at a time). */
const paragraphs = (doc: unknown): number =>
  ((doc as { content?: { content?: unknown[] }[] } | null)?.content ?? []).filter((b) => b.content?.length).length;

export function LessonEditor({
  lesson,
  localization,
  role,
  topics,
  websiteUrl,
  voiceError,
  initialStep,
}: {
  lesson: Lesson;
  localization: Localization;
  role: Role | undefined;
  topics: { slug: string; name: string }[];
  websiteUrl: string;
  /** Why the voice-overs chosen when the lesson was created didn't start, if they didn't. */
  voiceError?: string | null;
  /** The step in the address (?step=…); otherwise the first unfinished one. */
  initialStep?: StepId | null;
}) {
  const router = useRouter();
  const draft = localization.draft;
  const published = localization.published;

  const [lockVersion, setLockVersion] = useState(draft?.lockVersion ?? 0);
  const [status, setStatus] = useState(draft?.status ?? null);
  const [script, setScript] = useState<ScriptValues>({
    title: draft?.title ?? "",
    summary: draft?.summary ?? "",
    level: (draft?.cefrLevel ?? "") as CefrLevel | "",
    topicSlugs: draft?.topics.map((t) => t.slug) ?? [],
  });
  const body = useRef<JSONContent | undefined>(draft?.body as JSONContent | undefined);
  const [linked, setLinked] = useState<string[]>(() => linkedIds(draft?.body as JSONContent | undefined));
  const [keys, setKeys] = useState<Set<string>>(() => keyIds(draft?.body as JSONContent | undefined));
  const [senses, setSenses] = useState<Record<string, SenseCardFragment>>(
    Object.fromEntries((draft?.vocabulary ?? []).map((s) => [s.revisionId, s]))
  );
  const [sets, setSets] = useState<EditorSet[]>(fromPayload(draft?.exercises));
  const [textDirty, setTextDirty] = useState(false);
  const [exercisesDirty, setExercisesDirty] = useState(false);
  const [message, setMessage] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const dirty = textDirty || exercisesDirty;

  const editable = status === "DRAFT" && canWrite(role) && !lesson.archivedAt;

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function after(result: actions.ActionResult, success: string, refresh = true) {
    if (!result.ok) {
      setMessage({ tone: "bad", text: result.message });
      return false;
    }
    const d = result.summary.localizations[0]?.draft;
    setLockVersion(d?.lockVersion ?? 0);
    setStatus(d?.status ?? null);
    setMessage({ tone: "good", text: success });
    if (refresh) router.refresh();
    return true;
  }

  /** Saves the script (title, summary, level, topics, text); false when it couldn't be saved. */
  async function saveScript(): Promise<boolean> {
    // Plain JSON: Tiptap's attribute objects aren't plain, and React can't send them to a server action as-is.
    const saved = JSON.parse(JSON.stringify(body.current ?? { type: "doc", content: [] })) as unknown;
    const result = await actions.saveDraft(localization.id, lockVersion, {
      title: script.title,
      summary: script.summary.trim() || null,
      cefrLevel: script.level || null,
      body: saved,
      topicSlugs: script.topicSlugs,
    });
    if (!after(result, "Saved.", false)) return false;
    setTextDirty(false);
    // Voice-overs read the saved text: count it, and see which voice-overs it made out of date.
    setSavedBody(saved);
    const fresh = await actions.draftTracks(lesson.id);
    if (fresh.ok) setTracks(fresh.tracks);
    return true;
  }
  const saveText = () => startTransition(async () => void (await saveScript()));
  /** "Suggest vocabulary / questions" read the saved script: save unsaved changes first. */
  const ensureSaved = async () => (textDirty ? saveScript() : true);

  /** Saves the exercise sets; false when they couldn't be saved. */
  async function saveExercises(): Promise<boolean> {
    const payload = toPayload(sets);
    if (typeof payload === "string") {
      setMessage({ tone: "bad", text: payload });
      return false;
    }
    const result = await actions.saveExercises(localization.id, lockVersion, payload);
    if (!after(result, "Exercises saved.", false)) return false;
    setExercisesDirty(false);
    return true;
  }
  const saveSets = () => startTransition(async () => void (await saveExercises()));

  const vocabulary = useMemo(
    () => linked.map((id) => senses[id]).filter((s): s is SenseCardFragment => Boolean(s)),
    [linked, senses]
  );
  const [tracks, setTracks] = useState(draft?.audioTracks ?? []);
  const [savedBody, setSavedBody] = useState<unknown>(draft?.body);
  const [questionDrafts, setQuestionDrafts] = useState<QuestionSuggestionsFieldsFragment>(
    draft?.questionSuggestions ?? { state: "IDLE", usedLanguageModel: null, items: [] }
  );
  const [suggestions, setSuggestions] = useState<SuggestionsFieldsFragment>(
    draft?.vocabularySuggestions ?? { state: "IDLE", usedLanguageModel: null, items: [] }
  );
  const [words, setWords] = useState(() => countWords(draft?.body as JSONContent | undefined));
  const [translations, setTranslations] = useState(() => emptyTranslations("vi"));
  const [lexical, setLexical] = useState<LexicalItemFieldsFragment[]>([]);
  const translationPart = translationSummary(translations);
  const [analysis, setAnalysis] = useState(emptyAnalysis);
  const analysisPart = analysisSummary(analysis);
  const parts = sectionStates({
    words,
    level: script.level,
    toCheck: suggestions.items.filter((i) => i.status === "PENDING").length,
    findingWords: suggestions.state === "WORKING",
    questionsToCheck: questionDrafts.items.filter((i) => i.status === "PENDING").length,
    findingQuestions: questionDrafts.state === "WORKING",
    textDirty,
    tracks,
    vocabulary,
    keys,
    sets,
    exercisesDirty,
    lexical: lexicalCounts(lexical),
  });
  // Review and publishing wait for every part (the API checks too); saving never does.
  const unfinished = SECTION_IDS.filter((id) => parts[id].state !== "done");
  const canApprove = role === "OWNER" || role === "ADMIN";

  // The step being shown: from the address, else where work is left (a reviewer starts at Publish).
  const [step, setStep] = useState<StepId>(
    () =>
      initialStep ??
      (status === "IN_REVIEW"
        ? "publish"
        : ((["script", "vocabulary", "questions", "voice"] as const).find((id) => parts[id].state !== "done") ??
          "publish"))
  );
  /** Shows a step, and keeps it in the address so a reload (or the editor reloading after a save) stays there. */
  function go(id: StepId) {
    setStep(id);
    // The browser's own history (Next keeps its router in step): no server round trip, nothing reloaded.
    window.history.replaceState(null, "", `/lessons/${lesson.id}?step=${id}`);
    document.getElementById("lesson-steps")?.scrollIntoView({ block: "start" });
  }

  if (!draft) {
    return (
      <div className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-6">
        <p>
          {lesson.archivedAt
            ? "This lesson is archived: it's no longer on the site."
            : `Published as revision ${published?.revisionNo}. To change it, start a new draft: the live lesson stays as it is until the new draft is published.`}
        </p>
        <div className="flex flex-wrap gap-3">
          {published && !lesson.archivedAt ? (
            <a
              href={`${websiteUrl}/reading/${localization.slug}`}
              target="_blank"
              rel="noreferrer"
              className="rounded-full border border-line px-4 py-2 hover:border-accent"
            >
              View on the site
            </a>
          ) : null}
          {canWrite(role) && !lesson.archivedAt ? (
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                startTransition(async () => void after(await actions.startDraft(localization.id), "New draft started."))
              }
              className="rounded-full bg-accent px-5 py-2 font-semibold text-on-accent hover:bg-accent-strong disabled:opacity-60"
            >
              Start a new draft
            </button>
          ) : null}
        </div>
        {message ? (
          <p role="status" className={message.tone === "bad" ? "text-bad" : "text-good"}>
            {message.text}
          </p>
        ) : null}
      </div>
    );
  }

  const stepStates: Record<StepId, SectionState> = {
    script: parts.script.state,
    vocabulary: parts.vocabulary.state,
    questions: parts.questions.state,
    voice: parts.voice.state,
    publish: status === "IN_REVIEW" ? "working" : dirty ? "unsaved" : "todo",
  };
  const publishSummary = unfinished.length
    ? `Still to finish: ${unfinished.map((id) => stepTitle(id)).join(", ")}`
    : status === "IN_REVIEW"
      ? "In review: a reviewer publishes it or returns it"
      : "Every step is done: preview it, then publish";

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)]">
      <div className="flex min-w-0 flex-col gap-4">
        <div id="lesson-steps" className="scroll-mt-4">
          <LessonStepper current={step} states={stepStates} onStep={go} />
        </div>

        <StepPanel
          id="script"
          current={step}
          summary={parts.script.summary}
          state={parts.script.state}
          intro="Choose the script file (.docx or .txt): the title, the summary and the paragraphs are filled in from it. Check them, pick the level and topics, then save."
        >
          <ScriptFields
            values={script}
            onChange={(next) => {
              setScript(next);
              setTextDirty(true);
            }}
            topics={topics}
            editable={editable}
            site={lesson.site}
            initialBody={draft.body}
            onBody={(doc) => {
              body.current = doc;
              setWords(countWords(doc));
              setLinked(linkedIds(doc));
              setKeys(keyIds(doc));
              setTextDirty(true);
            }}
            onSenseChosen={(sense) => setSenses((prev) => ({ ...prev, [sense.revisionId]: sense }))}
            footer={
              editable ? (
                <button
                  type="button"
                  onClick={saveText}
                  disabled={pending || !textDirty}
                  className="self-start rounded-full border border-line px-5 py-2 font-semibold hover:border-accent disabled:opacity-50"
                >
                  {pending ? "Saving…" : textDirty ? "Save script" : "Script saved"}
                </button>
              ) : null
            }
          />
          {editable && textDirty ? (
            <StepNav
              current={step}
              onStep={go}
              nextLabel="Save and continue"
              nextDisabled={pending || !script.title.trim()}
              onNext={saveScript}
            />
          ) : (
            <StepNav current={step} onStep={go} />
          )}
        </StepPanel>

        <StepPanel
          id="vocabulary"
          current={step}
          summary={parts.vocabulary.summary}
          state={parts.vocabulary.state}
          intro={
            canApprove
              ? "Add the vocabulary file: every word, phrase, idiom, structure and paraphrase in it becomes a draft item. Check each one and approve it."
              : "Add the vocabulary file: every word, phrase, idiom, structure and paraphrase in it becomes a draft item. An owner or admin checks and approves them."
          }
        >
          <LexicalItemsPanel
            resourceId={lesson.id}
            localizationId={localization.id}
            lockVersion={lockVersion}
            editable={editable}
            canApprove={canApprove}
            items={lexical}
            onItems={setLexical}
          />
          <details
            className="rounded-2xl border border-line"
            // Open once there's something in it: suggestions to check or words already linked.
            open={suggestions.items.length > 0 || vocabulary.length > 0 || undefined}
          >
            <summary className="cursor-pointer p-4 font-semibold">
              Words linked in the text{" "}
              <span className="text-sm font-normal text-muted">(optional AI suggestions; not shown to learners)</span>
            </summary>
            <div className="flex flex-col gap-4 border-t border-line p-4">
              <VocabularySuggestions
                resourceId={lesson.id}
                localizationId={localization.id}
                lockVersion={lockVersion}
                editable={editable}
                saved={!dirty}
                hasScript={words > 0}
                ensureSaved={ensureSaved}
                data={suggestions}
                onData={setSuggestions}
                paragraphs={paragraphs(savedBody)}
                onApproved={(text) => {
                  setMessage({ tone: "good", text });
                  router.refresh(); // the draft's text now has the new links: the editor reloads with it
                }}
              />
              <VocabularyList vocabulary={vocabulary} keys={keys} />
            </div>
          </details>
          <StepNav current={step} onStep={go} />
        </StepPanel>

        <StepPanel
          id="questions"
          current={step}
          summary={parts.questions.summary}
          state={parts.questions.state}
          intro="The lesson's questions: add them from a questions file or by hand, or let the local AI draft some to check."
        >
          <QuestionSuggestions
            resourceId={lesson.id}
            localizationId={localization.id}
            lockVersion={lockVersion}
            editable={editable}
            saved={!dirty}
            hasScript={words > 0}
            ensureSaved={ensureSaved}
            paragraphs={paragraphs(savedBody)}
            data={questionDrafts}
            onData={setQuestionDrafts}
            onApproved={(text) => {
              setMessage({ tone: "good", text });
              router.refresh(); // the exercises changed on the server: the editor reloads with them
            }}
          />
          <ExercisesEditor
            sets={sets}
            disabled={!editable}
            onChange={(next) => {
              setSets(next);
              setExercisesDirty(true);
            }}
          />
          {editable ? (
            <button
              type="button"
              onClick={saveSets}
              disabled={pending || !exercisesDirty}
              className="self-start rounded-full border border-line px-5 py-2 font-semibold hover:border-accent disabled:opacity-50"
            >
              {pending ? "Saving…" : exercisesDirty ? "Save exercises" : "Exercises saved"}
            </button>
          ) : null}
          {editable && exercisesDirty ? (
            <StepNav
              current={step}
              onStep={go}
              nextLabel="Save and continue"
              nextDisabled={pending}
              onNext={saveExercises}
            />
          ) : (
            <StepNav current={step} onStep={go} />
          )}
        </StepPanel>

        <StepPanel
          id="voice"
          current={step}
          summary={parts.voice.summary}
          state={parts.voice.state}
          intro="Make the voice-over from the saved script, listen to it and approve it. It uses ElevenLabs credits."
        >
          <VoiceoverPanel
            resourceId={lesson.id}
            localizationId={localization.id}
            siteId={lesson.site.id}
            editable={editable}
            textSaved={!textDirty}
            text={voiceText(savedBody)}
            speakerNames={draft.speakerNames}
            tracks={tracks}
            onTracks={setTracks}
            initialError={voiceError}
          />
          <StepNav current={step} onStep={go} />
        </StepPanel>

        <StepPanel id="publish" current={step} summary={publishSummary} state={stepStates.publish}>
          {unfinished.length && status ? (
            <div className="rounded-2xl bg-sun/50 p-4 text-sm text-on-pastel">
              <p className="font-semibold">Finish before it can go out:</p>
              <ul className="mt-1 flex flex-col gap-0.5">
                {unfinished.map((id) => (
                  <li key={id}>
                    <button type="button" onClick={() => go(id)} className="underline underline-offset-2">
                      {stepTitle(id)}
                    </button>
                    {parts[id].state === "unsaved" ? " (unsaved)" : ""}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={`/lessons/${lesson.id}/preview`}
              target="_blank"
              className="rounded-full border border-line px-4 py-2 text-center hover:border-accent"
            >
              Preview
            </Link>
            {status === "DRAFT" && canPublishNow(role) ? (
              <button
                type="button"
                disabled={pending || dirty || unfinished.length > 0}
                title={dirty ? "Save your changes first" : unfinished.length ? "Finish every step first" : undefined}
                onClick={() => {
                  if (!window.confirm("Publish now? It goes live on the site straight away, without review.")) return;
                  startTransition(
                    async () =>
                      void after(
                        await actions.publishNow(localization.id, lockVersion),
                        "Published. It's live on the site."
                      )
                  );
                }}
                className="rounded-full bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-strong disabled:opacity-50"
              >
                Publish now
              </button>
            ) : null}
            {status === "DRAFT" && canWrite(role) ? (
              <button
                type="button"
                disabled={pending || dirty || unfinished.length > 0}
                title={dirty ? "Save your changes first" : unfinished.length ? "Finish every step first" : undefined}
                onClick={() =>
                  startTransition(
                    async () =>
                      void after(await actions.submitForReview(localization.id, lockVersion), "Sent for review.")
                  )
                }
                className={
                  canPublishNow(role)
                    ? "rounded-full border border-line px-4 py-2 hover:border-accent disabled:opacity-50"
                    : "rounded-full bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-strong disabled:opacity-50"
                }
              >
                Submit for review
              </button>
            ) : null}
            {status === "IN_REVIEW" && canReview(role) ? (
              <>
                <button
                  type="button"
                  disabled={pending || unfinished.length > 0}
                  onClick={() =>
                    startTransition(
                      async () =>
                        void after(
                          await actions.publish(localization.id, lockVersion),
                          "Published. It's live on the site."
                        )
                    )
                  }
                  className="rounded-full bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-strong disabled:opacity-50"
                >
                  Publish
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    const note = window.prompt("What should the editor change? (optional)");
                    if (note === null) return;
                    startTransition(
                      async () =>
                        void after(
                          await actions.returnToDraft(localization.id, lockVersion, note.trim() || null),
                          "Returned to the editor."
                        )
                    );
                  }}
                  className="rounded-full border border-line px-4 py-2 hover:border-accent disabled:opacity-50"
                >
                  Return to editor
                </button>
              </>
            ) : null}
            {status === "IN_REVIEW" && !canReview(role) ? (
              <p className="text-sm text-muted">Waiting for a reviewer.</p>
            ) : null}
          </div>

          <h3 className="mt-2 border-t border-line pt-4 font-semibold">
            Optional extras <span className="text-sm font-normal text-muted">(not needed to publish)</span>
          </h3>
          <EditorSection
            id="translation"
            step={<span aria-hidden="true">+</span>}
            title="Translation"
            summary={translationPart.summary}
            state={translationPart.state}
            tint="bg-sky"
          >
            <TranslationsPanel
              resourceId={lesson.id}
              localizationId={localization.id}
              lockVersion={lockVersion}
              editable={editable}
              saved={!dirty}
              hasScript={words > 0}
              ensureSaved={ensureSaved}
              paragraphs={paragraphs(savedBody)}
              data={translations}
              onData={setTranslations}
            />
          </EditorSection>
          <EditorSection
            id="analysis"
            step={<span aria-hidden="true">+</span>}
            title="Analysis Mode"
            summary={analysisPart.summary}
            state={analysisPart.state}
            tint="bg-sun"
          >
            <AnalysisPanel
              resourceId={lesson.id}
              localizationId={localization.id}
              lockVersion={lockVersion}
              editable={editable}
              saved={!dirty}
              hasScript={words > 0}
              ensureSaved={ensureSaved}
              data={analysis}
              onData={setAnalysis}
            />
          </EditorSection>
          <StepNav current={step} onStep={go} />
        </StepPanel>
      </div>

      <aside className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-5 lg:sticky lg:top-6">
        <p className="text-sm text-muted">
          {status === "IN_REVIEW" ? "In review" : "Draft"} · revision {draft.revisionNo}
          {published ? ` · revision ${published.revisionNo} is live` : " · not published yet"}
        </p>
        <p className="text-sm">
          Now: <span className="font-semibold">{stepTitle(step)}</span>
          {step !== "publish" ? (
            <>
              {" "}
              ·{" "}
              <button type="button" onClick={() => go("publish")} className="text-accent underline underline-offset-2">
                go to Publish
              </button>
            </>
          ) : null}
        </p>
        <Link
          href={`/lessons/${lesson.id}/preview`}
          target="_blank"
          className="rounded-full border border-line px-4 py-2 text-center text-sm hover:border-accent"
        >
          Preview
        </Link>
        <div aria-live="polite">
          {message ? (
            <p className={`text-sm ${message.tone === "bad" ? "text-bad" : "text-good"}`}>{message.text}</p>
          ) : null}
          {dirty && editable ? (
            <p className="text-sm text-muted">You have unsaved changes. Save before publishing.</p>
          ) : null}
        </div>
        {(role === "OWNER" || role === "ADMIN") && published && !lesson.archivedAt ? (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (!window.confirm("Archive this lesson? It disappears from the site; nothing is deleted.")) return;
              startTransition(async () => void after(await actions.archive(lesson.id), "Archived."));
            }}
            className="rounded-full border border-line px-4 py-2 text-sm text-bad hover:border-bad"
          >
            Archive lesson
          </button>
        ) : null}
      </aside>
    </div>
  );
}

export type { EditorialSummaryFragment };
