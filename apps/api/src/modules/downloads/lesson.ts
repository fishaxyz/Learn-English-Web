import { schema, type Database } from "@english/database";
import { titleCase } from "@english/config/title-case";
import { and, eq, isNull } from "drizzle-orm";
import { exerciseSetsForEditing } from "../assessment/service";
import type { ExerciseSetInput } from "../assessment/schemas";
import { approvedAnalyses } from "../analysis/service";
import { approvedLexicalItems } from "../lexical-items/service";
import { approvedTranslations } from "../translations/service";
import { blockTexts, type RichTextDocument } from "../rich-text";

type Analysis = Awaited<ReturnType<typeof approvedAnalyses>>[number];
/** A passage paragraph with its approved sentence analyses (offsets into `text`, code points). */
export type DownloadParagraph = { blockId: string; text: string; analyses: Analysis[] };
/** An approved sentence translation: its sentence's place in a paragraph (code points) and the translation. */
export type DownloadTranslation = { locale: string; blockId: string; start: number; end: number; text: string };

/** What a lesson's downloads are made from: its published version only (ADR 0013). */
export type DownloadLesson = {
  slug: string;
  title: string;
  summary: string | null;
  /** The passage, one paragraph per block with text. */
  paragraphs: string[];
  sets: ExerciseSetInput[];
  lexicalItems: Awaited<ReturnType<typeof approvedLexicalItems>>;
  /** The passage with Analysis Mode's approved analyses (ADR 0019). */
  passage: DownloadParagraph[];
  analysed: boolean;
  /** Approved sentence translations, every language (ADR 0009). */
  translations: DownloadTranslation[];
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
  const [sets, lexicalItems, analyses, translations] = await Promise.all([
    exerciseSetsForEditing(db, r.id),
    approvedLexicalItems(db, { id: r.id, richText: r.richText }),
    approvedAnalyses(db, r.id),
    approvedTranslations(db, r.id),
  ]);
  // Offsets are into the block's text as written: the passage keeps it untrimmed.
  const passage = [...blockTexts(r.richText as RichTextDocument)]
    .filter(([, text]) => text.trim())
    .map(([blockId, text]) => ({ blockId, text, analyses: analyses.filter((a) => a.blockId === blockId) }));
  return {
    slug: row.slug,
    // Shown as learners see it on the site (ADR 0013): title case.
    title: titleCase(r.title),
    summary: r.summary,
    paragraphs: [...blockTexts(r.richText as RichTextDocument).values()].map((t) => t.trim()).filter(Boolean),
    sets,
    lexicalItems,
    passage,
    analysed: analyses.length > 0,
    translations: translations.map(({ locale, blockId, start, end, text }) => ({ locale, blockId, start, end, text })),
  };
}
