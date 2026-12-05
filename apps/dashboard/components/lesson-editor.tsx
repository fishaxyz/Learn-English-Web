"use client";

import type { LexicalItemFieldsFragment, QuestionSuggestionsFieldsFragment } from "@english/graphql";
import type { CefrLevel, EditorialLessonQuery, EditorialSummaryFragment, SenseCardFragment } from "@english/graphql";
import type { JSONContent } from "@tiptap/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import * as actions from "../app/(editor)/lessons/[id]/actions";
import { fromPayload, toPayload, type EditorSet } from "../lib/exercises";
import { voiceText } from "../lib/voice-text";
import { EditorSection, StateChip, type SectionState } from "./editor-section";
import { ExercisesEditor } from "./exercises-editor";
import {
  countWords,
  keyIds,
  linkedIds,
  ScriptFields,
  SECTION_IDS,
  sectionStates,
  type SectionId,
  type ScriptValues,
  type Topic,
} from "./lesson-parts";
import { LessonStepper, StepNav, StepPanel, stepTitle, type StepId } from "./lesson-steps";
import { QuestionSuggestions } from "./question-suggestions";
import { emptyTranslations, translationSummary, TranslationsPanel } from "./translations-panel";
import { AnalysisPanel, analysisSummary, emptyAnalysis } from "./analysis-panel";
import { lexicalCounts, LexicalItemsPanel } from "./lexical-items-panel";
import { VoiceoverPanel } from "./voiceover-panel";
import { PreparationPanel, PreparationStatus } from "./preparation-panel";
import { TranslationChoice } from "./translation-choice";
import { DeleteLessonDialog } from "./delete-lesson-dialog";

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
  topics: Topic[];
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
  /** The delete confirmation is open (ADR 0040). */
  const [deleting, setDeleting] = useState(false);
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
    // A reading's translation and grammar carry on for a new script while they're being made: show it at once.
    if (lesson.kind === "READING") {
      const fresh = await actions.draftPreparation(lesson.id);
      if (fresh.ok) setPreparation(fresh.preparation);
    }
    setTextDirty(false);
    // Voice-overs read the saved text: count it, and see which voice-overs it made out of date.
    setSavedBody(saved);
    const fresh = await actions.draftTracks(lesson.id);
    if (fresh.ok) setTracks(fresh.tracks);
    return true;
  }
  const saveText = () => startTransition(async () => void (await saveScript()));

  /** Apply: an unsaved script is saved first; then the languages are kept and the work starts on it. */
  async function apply() {
    setApplying(true);
    setApplyMessage(null);
    try {
      if (textDirty && !(await saveScript())) return;
      const r = await actions.applyTranslation(localization.id, languages);
      if (!r.ok) setApplyMessage(r.message);
      const fresh = await actions.draftPreparation(lesson.id);
      if (fresh.ok) setPreparation(fresh.preparation);
    } finally {
      setApplying(false);
    }
  }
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
  const [words, setWords] = useState(() => countWords(draft?.body as JSONContent | undefined));
  const [translations, setTranslations] = useState(() => emptyTranslations("vi"));
  const [lexical, setLexical] = useState<LexicalItemFieldsFragment[]>([]);
  const translationPart = translationSummary(translations);
  const [analysis, setAnalysis] = useState(emptyAnalysis);
  const [preparation, setPreparation] = useState(draft?.preparation ?? null);
  // A reading's translation languages (ADR 0034); Apply keeps them and starts the work (ADR 0035).
  const [languages, setLanguages] = useState<string[]>(draft?.translationLocales ?? ["vi"]);
  const [applying, setApplying] = useState(false);
  const [applyMessage, setApplyMessage] = useState<string | null>(null);
  // Bumped when the automatic work finishes: the review panels are mounted again, loading what was made.
  const [reviewRound, setReviewRound] = useState(0);
  // Publishing waits while the translation and grammar are being made (the API refuses too).
  const preparing = !!preparation?.working;
  // A reading's voice-over comes after them and a last pause (ADR 0033): one heavy job at a time.
  const voiceWaits =
    lesson.kind === "READING" && (preparing || !!preparation?.voiceOverAt)
      ? preparing
        ? "Waits for the translation & grammar (made in the Script step), and a short pause after them."
        : "Opens after a short pause, once the computer has rested (see above)."
      : null;
  const analysisPart = analysisSummary(analysis);
  const parts = sectionStates({
    words,
    level: script.level,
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
        : ((["script", "vocabulary", "questions"] as const).find((id) => parts[id].state !== "done") ?? "publish"))
  );
  /** Shows a step, and keeps it in the address so a reload (or the editor reloading after a save) stays there. */
  function go(id: StepId) {
    setStep(id);
    // The browser's own history (Next keeps its router in step): no server round trip, nothing reloaded.
    window.history.replaceState(null, "", `/lessons/${lesson.id}?step=${id}`);
    document.getElementById("lesson-steps")?.scrollIntoView({ block: "start" });
  }

  /** A part of the lesson by name: the voice-over is part of Publish. */
  const partTitle = (id: SectionId) => (id === "voice" ? "Voice-over" : stepTitle(id));
  function goToPart(id: SectionId) {
    if (id !== "voice") return go(id);
    go("publish");
    // Once Publish is shown (it's hidden until this render): down to its voice-over.
    requestAnimationFrame(() => document.getElementById("voice")?.scrollIntoView({ block: "start" }));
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
    // Publish holds the voice-over: it shows how that stands until it's done.
    publish:
      status === "IN_REVIEW"
        ? "working"
        : dirty
          ? "unsaved"
          : parts.voice.state !== "done"
            ? parts.voice.state
            : "todo",
  };
  /** The translation and Analysis Mode panels: for reviewing a reading's automatic ones, or making an essay's. */
  const reviewPanels = (
    <>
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
    </>
  );
  const publishSummary = unfinished.length
    ? `Still to finish: ${unfinished.map(partTitle).join(", ")}`
    : status === "IN_REVIEW"
      ? "In review: a reviewer publishes it or returns it"
      : "Every step is done: preview it, then publish";

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)]">
      <div className="flex min-w-0 flex-col gap-4">
        {/* Where a new step scrolls back to: just above the step bar, which itself stays at the top of the window. */}
        <div id="lesson-steps" aria-hidden="true" className="-mb-4 scroll-mt-4" />
        <LessonStepper current={step} states={stepStates} onStep={go} />

        <StepPanel
          id="script"
          current={step}
          summary={parts.script.summary}
          state={parts.script.state}
          nav={
            editable && textDirty ? (
              <StepNav
                current={step}
                onStep={go}
                nextLabel="Save and continue"
                nextDisabled={pending || !script.title.trim()}
                onNext={saveScript}
                top
              />
            ) : (
              <StepNav current={step} onStep={go} top />
            )
          }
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
            afterUpload={
              lesson.kind === "READING" ? (
                <TranslationChoice
                  value={languages}
                  editable={editable}
                  onChange={setLanguages}
                  onApply={() => void apply()}
                  applying={applying}
                  changed={!!preparation?.started && languages.join(",") !== preparation.locales.join(",")}
                  message={applyMessage}
                >
                  {preparation ? (
                    <PreparationPanel
                      lockVersion={lockVersion}
                      resourceId={lesson.id}
                      localizationId={localization.id}
                      editable={editable}
                      data={preparation}
                      onData={setPreparation}
                      review={<div key={reviewRound}>{reviewPanels}</div>}
                      onFinished={() => setReviewRound((n) => n + 1)}
                    />
                  ) : null}
                </TranslationChoice>
              ) : null
            }
            highlights={lexical.map((i) => ({
              id: i.id,
              text: i.text,
              approved: i.status === "APPROVED",
              overlaps: i.kind === "PARAPHRASE",
            }))}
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
        </StepPanel>

        <StepPanel
          id="vocabulary"
          current={step}
          summary={parts.vocabulary.summary}
          state={parts.vocabulary.state}
          intro={
            canApprove
              ? "Add the vocabulary from your file or from the AI. Check each item and approve it: approved items are highlighted in the script."
              : "Add the vocabulary from your file or from the AI. An owner or admin checks and approves them: approved items are highlighted in the script."
          }
          nav={<StepNav current={step} onStep={go} top />}
        >
          <LexicalItemsPanel
            resourceId={lesson.id}
            localizationId={localization.id}
            lockVersion={lockVersion}
            editable={editable}
            canApprove={canApprove}
            hasScript={words > 0}
            ensureSaved={ensureSaved}
            items={lexical}
            onItems={setLexical}
          />
        </StepPanel>

        <StepPanel
          id="questions"
          current={step}
          summary={parts.questions.summary}
          state={parts.questions.state}
          intro="The lesson's questions: add them from a questions file or by hand, or let the local AI draft some to check."
          nav={
            editable && exercisesDirty ? (
              <StepNav
                current={step}
                onStep={go}
                nextLabel="Save and continue"
                nextDisabled={pending}
                onNext={saveExercises}
                top
              />
            ) : (
              <StepNav current={step} onStep={go} top />
            )
          }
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
        </StepPanel>

        <StepPanel
          id="publish"
          current={step}
          summary={publishSummary}
          state={stepStates.publish}
          nav={<StepNav current={step} onStep={go} top />}
        >
          {unfinished.length && status ? (
            <div className="rounded-2xl bg-sun/50 p-4 text-sm text-on-pastel">
              <p className="font-semibold">Finish before it can go out:</p>
              <ul className="mt-1 flex flex-col gap-0.5">
                {unfinished.map((id) => (
                  <li key={id}>
                    <button type="button" onClick={() => goToPart(id)} className="underline underline-offset-2">
                      {partTitle(id)}
                    </button>
                    {parts[id].state === "unsaved" ? " (unsaved)" : ""}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {/* Made in the Script step from the saved script, one step at a time (ADR 0032–0034); publishing waits
              while it's being made, the voice-over until after a last pause. */}
          {preparation && lesson.kind === "READING" ? (
            <PreparationStatus data={preparation} onOpen={() => go("script")} />
          ) : (
            <>
              <h3 className="font-semibold">
                Optional extras <span className="text-sm font-normal text-muted">(not needed to publish)</span>
              </h3>
              {reviewPanels}
            </>
          )}

          {/* The voice-over comes last, just before publishing: it reads the final, saved script. */}
          <section
            id="voice"
            aria-labelledby="voice-title"
            className="flex scroll-mt-28 flex-col gap-3 rounded-2xl border border-line bg-paper p-4"
          >
            <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h3 id="voice-title" className="text-lg font-bold">
                Voice-over
              </h3>
              <StateChip state={parts.voice.state} />
              <span className="w-full text-sm text-muted">{parts.voice.summary}</span>
            </header>
            <p className="text-sm text-muted">
              Make the voice-over from the saved script, listen to it and approve it. It uses ElevenLabs credits, so
              make it once the script is final.
            </p>
            <VoiceoverPanel
              resourceId={lesson.id}
              localizationId={localization.id}
              siteId={lesson.site.id}
              editable={editable}
              textSaved={!textDirty}
              waitsFor={voiceWaits}
              text={voiceText(savedBody)}
              speakerNames={draft.speakerNames}
              tracks={tracks}
              onTracks={setTracks}
              initialError={voiceError}
            />
          </section>

          <h3 className="font-semibold">Publish the lesson</h3>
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
                disabled={pending || dirty || unfinished.length > 0 || preparing}
                title={
                  dirty
                    ? "Save your changes first"
                    : unfinished.length
                      ? "Finish every step first"
                      : preparing
                        ? "Wait for the translation and grammar to be made"
                        : undefined
                }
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
                disabled={pending || dirty || unfinished.length > 0 || preparing}
                title={
                  dirty
                    ? "Save your changes first"
                    : unfinished.length
                      ? "Finish every step first"
                      : preparing
                        ? "Wait for the translation and grammar to be made"
                        : undefined
                }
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
                  disabled={pending || unfinished.length > 0 || preparing}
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
        {role === "OWNER" || role === "ADMIN" ? (
          <button
            type="button"
            disabled={pending}
            onClick={() => setDeleting(true)}
            className="rounded-full border border-line px-4 py-2 text-sm text-bad hover:border-bad"
          >
            Delete lesson
          </button>
        ) : null}
        <DeleteLessonDialog
          lesson={
            deleting
              ? {
                  id: lesson.id,
                  title: draft?.title ?? published?.title ?? "this lesson",
                  live: !!published && !lesson.archivedAt,
                  everPublished: !!published,
                }
              : null
          }
          onClose={(deleted) => {
            setDeleting(false);
            if (deleted) router.push("/lessons");
          }}
        />
      </aside>
    </div>
  );
}

export type { EditorialSummaryFragment };
