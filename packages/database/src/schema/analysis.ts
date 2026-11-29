import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, id } from "./common";
import { resourceRevisions } from "./content";
import { sites, users } from "./identity";

/** A sentence's part: Subject, Verb, Object, Complement or Adverbial (code points into the block). */
export type SentencePart = { role: "S" | "V" | "O" | "C" | "A"; start: number; end: number };
/**
 * A subordinate clause (code points into the block) and the part it plays in the clause around it: a noun clause can
 * be a Subject or an Object, an adverbial clause an Adverbial; a relative clause describes a noun (no part).
 */
export type SentenceClause = {
  kind: "relative" | "adverbial" | "noun";
  role: "S" | "O" | "C" | "A" | null;
  start: number;
  end: number;
};

/**
 * Analysis Mode (ADR 0019): one sentence of a revision's script, split into its parts (SVOCA) and subordinate
 * clauses. The worker drafts it from the grammar (DRAFT, `unsure` when the parse is doubtful); an editor checks,
 * corrects and approves it (APPROVED). Learners see approved analyses of the published revision only. Like
 * translations, `sourceText` is the sentence it was made from, so a changed sentence is noticed and drafted again.
 */
export const sentenceAnalyses = pgTable(
  "sentence_analyses",
  {
    id: id(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    revisionId: uuid().notNull(),
    blockId: text().notNull(),
    start: integer().notNull(),
    end: integer().notNull(),
    sourceText: text().notNull(),
    parts: jsonb().$type<SentencePart[]>().notNull().default([]),
    clauses: jsonb().$type<SentenceClause[]>().notNull().default([]),
    /** The draft's parse looked doubtful: editors check these first. */
    unsure: boolean().notNull().default(false),
    /** DRAFT (made by the worker, waiting for an editor) or APPROVED. */
    status: text().notNull().default("DRAFT"),
    decidedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: "sentence_analyses_revision_fk",
      columns: [t.revisionId, t.siteId],
      foreignColumns: [resourceRevisions.id, resourceRevisions.siteId],
    }).onDelete("cascade"),
    unique("sentence_analyses_sentence").on(t.revisionId, t.blockId, t.start),
    index("sentence_analyses_revision").on(t.revisionId, t.status),
    check("sentence_analyses_status", sql`${t.status} in ('DRAFT', 'APPROVED')`),
    check("sentence_analyses_span", sql`${t.start} >= 0 and ${t.end} > ${t.start}`),
  ]
);
