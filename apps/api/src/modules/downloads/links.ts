import { schema, type Database } from "@english/database";
import { eq, sql } from "drizzle-orm";
import { approvedLexicalCount } from "../lexical-items/service";

const FILES = [
  { file: "READING_TEST", path: "reading-test" },
  { file: "ANSWER_KEY", path: "answer-key" },
  { file: "VOCABULARY", path: "vocabulary" },
] as const;
const FORMATS = [
  { format: "PDF", ext: "pdf" },
  { format: "DOCX", ext: "docx" },
] as const;

/**
 * The download links of a published version (ADR 0013): the Reading test always, the answer key when it has
 * questions, the vocabulary when it has approved items. Links name the version, so a new one gets new links.
 */
export async function lessonDownloads(db: Database, baseUrl: string, revisionId: string) {
  const [[sets], items] = await Promise.all([
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.exerciseSets)
      .where(eq(schema.exerciseSets.revisionId, revisionId)),
    approvedLexicalCount(db, revisionId),
  ]);
  const has = { READING_TEST: true, ANSWER_KEY: (sets?.n ?? 0) > 0, VOCABULARY: items > 0 };
  return FILES.filter((f) => has[f.file]).flatMap((f) =>
    FORMATS.map((x) => ({
      file: f.file,
      format: x.format,
      url: `${baseUrl}/downloads/${revisionId}/${f.path}.${x.ext}`,
    }))
  );
}
