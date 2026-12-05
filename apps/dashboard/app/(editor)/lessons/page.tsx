import { EditorialListDocument, EditorTopicsDocument } from "@english/graphql";
import type { Metadata } from "next";
import { ReadingLibrary } from "../../../components/reading-library";
import { editorQuery } from "../../../lib/api";
import { serverEnv } from "../../../lib/env";
import { readingRows } from "../../../lib/readings";
import { can, getViewer, membershipFor } from "../../../lib/viewer";

export const metadata: Metadata = { title: "Reading Library" };

/** Lessons loaded per "Load more" (the newest first; a search reaches any lesson). */
const PAGE = 100;

export default async function ReadingLibraryPage({
  searchParams,
}: {
  searchParams: Promise<{ site?: string; q?: string; more?: string }>;
}) {
  const viewer = await getViewer();
  const { site, q, more } = await searchParams;
  const membership = membershipFor(viewer, site);
  const pages = Math.min(Math.max(Number.parseInt(more ?? "1", 10) || 1, 1), 10);
  const search = q?.trim().slice(0, 100) || null;
  const [{ editorialResources, editorialResourceCount }, { topics }] = await Promise.all([
    editorQuery(EditorialListDocument, { siteId: membership.site.id, first: PAGE * pages, search }),
    editorQuery(EditorTopicsDocument, {}, membership.site.domain),
  ]);
  return (
    <ReadingLibrary
      total={editorialResourceCount}
      loaded={editorialResources.length}
      canLoadMore={editorialResources.length === PAGE * pages && pages < 10}
      nextPage={pages + 1}
      rows={readingRows(editorialResources)}
      topics={topics}
      newHref={can.write(membership.role) ? `/lessons/new?site=${membership.site.id}` : null}
      autoHref={can.autoLesson(membership.role) ? `/lessons/auto?site=${membership.site.id}` : null}
      canDelete={can.delete(membership.role)}
      websiteUrl={serverEnv().WEBSITE_URL}
    />
  );
}
