import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, jsonb, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { createdAt, id } from "./common";
import { resourceRevisions } from "./content";
import { sites, users } from "./identity";

/**
 * An Analysis Mode chunk of a sentence (code points from the sentence's start) and the piece of the sentence's
 * translation that means it (code points into the translation), ADR 0022.
 */
export type ChunkLink = { start: number; end: number; targetStart: number; targetEnd: number };

/**
 * A translation of one sentence of a revision's script, for bilingual reading (ADR 0009). The local language model
 * drafts it (DRAFT); an editor checks, edits and approves it (APPROVED). Learners see approved translations of the
 * published revision only. `start`/`end` are code-point offsets into the block, like lexical annotations;
 * `sourceText` is the English sentence it was made from, so a changed sentence is noticed and translated again.
 * Text only: translations have no voice-over.
 */
export const sentenceTranslations = pgTable(
  "sentence_translations",
  {
    id: id(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    revisionId: uuid().notNull(),
    /** vi, fr or de. */
    locale: text().notNull(),
    blockId: text().notNull(),
    start: integer().notNull(),
    end: integer().notNull(),
    sourceText: text().notNull(),
    text: text().notNull(),
    /** Each analysed chunk's piece of this translation (ADR 0022): hovering one lights up the other. */
    chunkLinks: jsonb().$type<ChunkLink[]>().notNull().default([]),
    /** DRAFT (made by the model, waiting for an editor) or APPROVED. */
    status: text().notNull().default("DRAFT"),
    decidedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: "sentence_translations_revision_fk",
      columns: [t.revisionId, t.siteId],
      foreignColumns: [resourceRevisions.id, resourceRevisions.siteId],
    }).onDelete("cascade"),
    unique("sentence_translations_sentence").on(t.revisionId, t.locale, t.blockId, t.start),
    index("sentence_translations_revision").on(t.revisionId, t.locale, t.status),
    check("sentence_translations_status", sql`${t.status} in ('DRAFT', 'APPROVED')`),
    check("sentence_translations_locale", sql`${t.locale} in ('vi', 'fr', 'de')`),
    check("sentence_translations_span", sql`${t.start} >= 0 and ${t.end} > ${t.start}`),
    check("sentence_translations_text", sql`length(${t.text}) between 1 and 4000`),
  ]
);

/**
 * One chunk of a sentence and its translation (ADR 0021): the chunk is an Analysis Mode part (code points from the
 * sentence's start, and its role), the text its translation.
 */
export type ChunkTranslation = {
  start: number;
  end: number;
  role: "S" | "V" | "O" | "C" | "A";
  text: string;
  /** The chunk aligner wasn't sure of this piece (ADR 0037): worth a look. */
  unsure?: boolean;
};

/**
 * A sentence translated chunk by chunk (ADR 0021), for the reading page's "Chunk by chunk" display: each chunk of
 * the sentence's approved analysis (ADR 0019) with its own translation, written beneath it. The local language model
 * drafts them (DRAFT); an editor checks and approves them (APPROVED). They belong to the analysis they were made
 * from: if the sentence or its chunks change, they no longer show (`sourceText` and the chunks' places tell).
 */
export const chunkTranslations = pgTable(
  "chunk_translations",
  {
    id: id(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    revisionId: uuid().notNull(),
    /** vi for now; fr and de later (the rest of the system already allows them). */
    locale: text().notNull(),
    blockId: text().notNull(),
    start: integer().notNull(),
    end: integer().notNull(),
    sourceText: text().notNull(),
    chunks: jsonb().$type<ChunkTranslation[]>().notNull().default([]),
    status: text().notNull().default("DRAFT"),
    decidedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: "chunk_translations_revision_fk",
      columns: [t.revisionId, t.siteId],
      foreignColumns: [resourceRevisions.id, resourceRevisions.siteId],
    }).onDelete("cascade"),
    unique("chunk_translations_sentence").on(t.revisionId, t.locale, t.blockId, t.start),
    index("chunk_translations_revision").on(t.revisionId, t.locale, t.status),
    check("chunk_translations_status", sql`${t.status} in ('DRAFT', 'APPROVED')`),
    check("chunk_translations_locale", sql`${t.locale} in ('vi', 'fr', 'de')`),
    check("chunk_translations_span", sql`${t.start} >= 0 and ${t.end} > ${t.start}`),
  ]
);
