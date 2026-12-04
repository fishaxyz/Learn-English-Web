import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AutoLessonForm } from "../../../../components/auto-lesson";
import { can, getViewer, membershipFor } from "../../../../lib/viewer";

export const metadata: Metadata = { title: "Auto Create Lesson" };

/** Auto Create Lesson (ADR 0029): the local AI writes a reading lesson; the manual New lesson page is unchanged. */
export default async function AutoCreateLesson({ searchParams }: { searchParams: Promise<{ site?: string }> }) {
  const viewer = await getViewer();
  const membership = membershipFor(viewer, (await searchParams).site);
  if (!can.autoLesson(membership.role)) notFound();
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href={`/lessons?site=${membership.site.id}`} className="text-sm text-accent hover:underline">
          ← Reading Library
        </Link>
        <h1 className="text-4xl font-extrabold tracking-tight">✨ Auto Create Lesson</h1>
        <p className="text-muted">
          The local AI writes a reading lesson for you, on this computer. You check and edit it like any other lesson,
          then publish it yourself. To write one by hand, use{" "}
          <Link href={`/lessons/new?site=${membership.site.id}`} className="font-semibold text-accent hover:underline">
            Create reading
          </Link>
          .
        </p>
      </div>
      <AutoLessonForm siteId={membership.site.id} />
    </div>
  );
}
