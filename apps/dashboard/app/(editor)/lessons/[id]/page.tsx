import { EditorialLessonDocument, EditorTopicsDocument } from "@english/graphql";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { StatusChip } from "../../../../components/status";
import { AutoWriteBanner } from "../../../../components/auto-lesson";
import { LessonEditor } from "../../../../components/lesson-editor";
import { isStep } from "../../../../lib/lesson-steps";
import { editorQuery } from "../../../../lib/api";
import { serverEnv } from "../../../../lib/env";
import { can, getViewer, roleOn } from "../../../../lib/viewer";

type Params = Promise<{ id: string }>;

export const metadata: Metadata = { title: "Edit lesson" };

/** Whether a rich-text document has any text in it. */
const hasText = (doc: unknown): boolean =>
  typeof doc === "object" && doc !== null
    ? "text" in doc && typeof doc.text === "string"
      ? doc.text.trim().length > 0
      : "content" in doc && Array.isArray(doc.content) && doc.content.some(hasText)
    : false;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export default async function EditLesson({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Promise<{ voiceError?: string; step?: string }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  // Set when voice-overs chosen earlier couldn't be started; shown as plain text.
  const voiceError = query.voiceError?.slice(0, 300) ?? null;
  // The step being shown (Script, Vocabulary, …), kept in the address.
  const step = isStep(query.step) ? query.step : null;
  if (!UUID.test(id)) notFound();
  const viewer = await getViewer();
  const { editorialResource: lesson } = await editorQuery(EditorialLessonDocument, { id });
  if (!lesson) notFound();
  const localization = lesson.localizations[0];
  if (!localization) notFound();
  const { topics } = await editorQuery(EditorTopicsDocument, {}, lesson.site.domain);
  const title = localization.draft?.title ?? localization.published?.title ?? "Untitled";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href={`/lessons?site=${lesson.site.id}`} className="text-sm text-accent hover:underline">
          ← Reading Library
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-4xl font-extrabold tracking-tight">{title}</h1>
          <StatusChip archivedAt={lesson.archivedAt} localization={localization} />
        </div>
        <p className="font-mono text-sm text-muted">/reading/{localization.slug}</p>
      </div>
      {localization.draft ? (
        <AutoWriteBanner
          state={localization.draft.autoWrite}
          localizationId={localization.id}
          canRetry={can.autoLesson(roleOn(viewer, lesson.site.id))}
          hasScript={hasText(localization.draft.body)}
        />
      ) : null}
      <LessonEditor
        // A fresh editor when the draft itself changes (started, published, suggestions approved).
        // Approving suggestions changes the draft's text on the server: a new lock version reloads the editor with it.
        key={localization.draft ? `${localization.draft.id}:${localization.draft.lockVersion}` : "none"}
        lesson={lesson}
        localization={localization}
        role={roleOn(viewer, lesson.site.id)}
        topics={topics}
        websiteUrl={serverEnv().WEBSITE_URL}
        voiceError={voiceError}
        initialStep={step}
      />
    </div>
  );
}
