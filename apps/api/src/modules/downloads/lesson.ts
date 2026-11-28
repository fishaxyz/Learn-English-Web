import { schema, type Database } from "@english/database";
import { and, eq, isNull } from "drizzle-orm";
import { exerciseSetsForEditing } from "../assessment/service";
import type { ExerciseSetInput } from "../assessment/schemas";
import { approvedLexicalItems } from "../lexical-items/service";
import { blockTexts, type RichTextDocument } from "../rich-text";

/** What a lesson's downloads are made from: its published version only (ADR 0013). */
export type DownloadLesson = {
  slug: string;
  title: string;
  summary: string | null;
  /** The passage, one paragraph per block with text. */
  paragraphs: string[];
  sets: ExerciseSetInput[];
  lexicalItems: Awaited<ReturnType<typeof approvedLexicalItems>>;
};

/**
 * The lesson whose published version is `revisionId`, or null: a draft, an older version, or an archived lesson has
 * no downloads (like lasting audio links, ADR 0005).
 */
export async function publishedLesson(db: Database, revisionId: string): Promise<DownloadLesson | null> {
  const { resourceRevisions: revision, resourceLocalizations: loc, resources } = schema;
  const [row] = await db
    .select({ revision, slug: loc.slug })
    .from(revision)
    .innerJoin(loc, and(eq(loc.publishedRevisionId, revision.id), eq(loc.siteId, revision.siteId)))
    .innerJoin(resources, eq(resources.id, loc.resourceId))
    .where(and(eq(revision.id, revisionId), isNull(resources.archivedAt)))
    .limit(1);
  if (!row) return null;
  const r = row.revision;
  const [sets, lexicalItems] = await Promise.all([
    exerciseSetsForEditing(db, r.id),
    approvedLexicalItems(db, { id: r.id, richText: r.richText }),
  ]);
  return {
    slug: row.slug,
    title: r.title,
    summary: r.summary,
    paragraphs: [...blockTexts(r.richText as RichTextDocument).values()].map((t) => t.trim()).filter(Boolean),
    sets,
    lexicalItems,
  };
}
