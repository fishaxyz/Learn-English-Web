import { schema, type Database } from "@english/database";
import { and, eq, sql } from "drizzle-orm";
import { approvedLexicalCount } from "../lexical-items/service";

const FILES = [
  { file: "READING_TEST", path: "reading-test" },
  { file: "ANSWER_KEY", path: "answer-key" },
  { file: "VOCABULARY", path: "vocabulary" },
  { file: "ANALYSIS", path: "analysis" },
  // The passage as the learner reads it: the reading page adds its switches (?translation=…&analysis=1&color=…).
  { file: "ARTICLE", path: "article" },
] as const;
const FORMATS = [
  { format: "PDF", ext: "pdf" },
  { format: "DOCX", ext: "docx" },
] as const;

/**
 * The download links of a published version (ADR 0013): the Reading test always, the answer key when it has
 * questions, the vocabulary when it has approved items, the Analysis Mode passage when it has approved analyses. Links name the version, so a new one gets new links.
 */
export async function lessonDownloads(db: Database, baseUrl: string, revisionId: string) {
  const [[sets], items, [analysed]] = await Promise.all([
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.exerciseSets)
      .where(eq(schema.exerciseSets.revisionId, revisionId)),
    approvedLexicalCount(db, revisionId),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.sentenceAnalyses)
      .where(and(eq(schema.sentenceAnalyses.revisionId, revisionId), eq(schema.sentenceAnalyses.status, "APPROVED"))),
  ]);
  const has = {
    READING_TEST: true,
    ANSWER_KEY: (sets?.n ?? 0) > 0,
    VOCABULARY: items > 0,
    ANALYSIS: (analysed?.n ?? 0) > 0,
    ARTICLE: true,
  };
  return FILES.filter((f) => has[f.file]).flatMap((f) =>
    FORMATS.map((x) => ({
      file: f.file,
      format: x.format,
      url: `${baseUrl}/downloads/${revisionId}/${f.path}.${x.ext}`,
    }))
  );
}
