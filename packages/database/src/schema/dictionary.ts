import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, id, updatedAt } from "./common";
import { mediaAssets, resourceRevisions } from "./content";
import { sites } from "./identity";

/**
 * The Quick dictionary's reference data (ADR 0014): one row per English word and part of speech, imported from
 * Wiktionary (CC BY-SA 4.0, via kaikki.org), with IPA gaps filled from ipa-dict (MIT). It isn't shown as such:
 * the site's dictionary entries are made from it, lesson by lesson. Shared by every site; re-imported whole.
 */
export const dictionaryReference = pgTable(
  "dictionary_reference",
  {
    /** As Wiktionary spells it (lowercase for common words). */
    word: text().notNull(),
    /** noun, verb, adj, adv, prep, conj, pron, det, intj, num, particle, phrase. A phrase has up to 4 words. */
    pos: text().notNull(),
    ipaUk: text(),
    ipaUs: text(),
    /** The most common meaning, short. */
    definition: text(),
    /** The translations of the most common meaning, by language: { vi: ["làm gián đoạn"], fr: [...] }. */
    translations: jsonb().$type<Record<string, string[]>>().notNull().default({}),
    /**
     * Word details (ADR 0044), candidates only: up to 4 everyday meanings (short), the synonyms Wiktionary gives for
     * them, and its word family (related and derived single words). The local AI picks from these for a site's entry.
     */
    senses: jsonb().$type<string[]>().notNull().default([]),
    synonyms: jsonb().$type<string[]>().notNull().default([]),
    family: jsonb().$type<string[]>().notNull().default([]),
  },
  (t) => [
    primaryKey({ name: "dictionary_reference_pk", columns: [t.word, t.pos] }),
    index("dictionary_reference_lower_word").on(sql`lower(${t.word})`),
    check("dictionary_reference_word", sql`length(${t.word}) between 1 and 100`),
  ]
);

/**
 * Where a translation on a card comes from: Wiktionary, the local AI (shown as a machine translation), an editor, or
 * the test stack's stand-in (replaced by the real AI, never the other way round).
 */
export type DictionaryTranslation = { text: string; source: "wiktionary" | "ai" | "editor" | "fake" };

/** An example sentence, with the word it shows (its code points: start inclusive, end exclusive). */
export type DictionaryExample = { text: string; start: number; end: number };

/**
 * A word's details (ADR 0044): meanings, word family and synonyms, each with its own example. The words come from
 * Wiktionary; the local AI chose the ones that fit and wrote the examples (shown to learners as AI-made). A synonym's
 * example is the first meaning's sentence with the synonym in the word's place.
 */
export type DictionaryDetails = {
  meanings: { definition: string; example: DictionaryExample }[];
  family: { word: string; pos: string; example: DictionaryExample }[];
  synonyms: { word: string; example: DictionaryExample }[];
  /** "ai" (the local model), or "fake" (the test stack's stand-in, made again by the real AI). */
  source: "ai" | "fake";
  model: string | null;
  madeAt: string;
};

/**
 * The site's Quick dictionary (ADR 0014): one entry per base word and part of speech, made from the reference data
 * the first time a published lesson uses it, then reused by every lesson. Each entry is voiced once, in a UK and a
 * US voice. Editors may correct an entry; the change shows in every lesson.
 */
export const dictionaryEntries = pgTable(
  "dictionary_entries",
  {
    id: id(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    /** The base form ("disrupt"). */
    word: text().notNull(),
    pos: text().notNull(),
    ipaUk: text(),
    ipaUs: text(),
    definition: text(),
    translations: jsonb().$type<Record<string, DictionaryTranslation>>().notNull().default({}),
    audioUkAssetId: uuid().references(() => mediaAssets.id, { onDelete: "set null" }),
    audioUsAssetId: uuid().references(() => mediaAssets.id, { onDelete: "set null" }),
    /** Which provider made the audio: "elevenlabs", or "fake" (the test stack's silence, voiced again for real). */
    audioProvider: text(),
    /** Why a word couldn't be voiced (it isn't tried again until an editor asks). */
    audioError: text(),
    /** Meanings, word family and synonyms with examples (ADR 0044); null until the local AI has made them. */
    details: jsonb().$type<DictionaryDetails>(),
    /** When the local AI couldn't make them (not tried again until an editor asks). */
    detailsError: text(),
    /**
     * The word bank (ADR 0045): the word's place in the common-words lists (NGSL 1.2: 1–2809 by frequency; NAWL 1.2,
     * academic: 3001 on), which list, and that list's learner definition. Null for words only from lessons.
     */
    commonRank: integer(),
    commonList: text(),
    commonDefinition: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("dictionary_entries_word").on(t.siteId, t.word, t.pos),
    index("dictionary_entries_site_word").on(t.siteId, t.word),
    check("dictionary_entries_word_length", sql`length(${t.word}) between 1 and 100`),
  ]
);

/**
 * The words of a published lesson that have a Quick dictionary card: where each is in the text (code points into its
 * block), and how the written form relates to its entry ("past tense of"). Made by the worker when a lesson is
 * published.
 */
export const revisionWords = pgTable(
  "revision_words",
  {
    revisionId: uuid().notNull(),
    siteId: uuid().notNull(),
    blockId: text().notNull(),
    start: integer().notNull(),
    end: integer().notNull(),
    entryId: uuid()
      .notNull()
      .references(() => dictionaryEntries.id, { onDelete: "cascade" }),
    /** "past tense of", "plural of"…, or null when the word is written in its base form. */
    form: text(),
    /**
     * For a phrase (ADR 0018), where its first part starts: the parts of a split phrase ("took … away") share it and
     * open one card. Null for a single word.
     */
    phraseStart: integer(),
  },
  (t) => [
    primaryKey({ name: "revision_words_pk", columns: [t.revisionId, t.blockId, t.start] }),
    foreignKey({
      name: "revision_words_revision_fk",
      columns: [t.revisionId, t.siteId],
      foreignColumns: [resourceRevisions.id, resourceRevisions.siteId],
    }).onDelete("cascade"),
    index("revision_words_entry").on(t.entryId),
    check("revision_words_span", sql`${t.start} >= 0 and ${t.end} > ${t.start}`),
  ]
);

/**
 * A site's Quick dictionary settings: the voices words are said in, and the ElevenLabs credit check. Voicing pauses
 * at 95% of the month's characters (a warning shows from 80%) until it's resumed or the month's allowance renews.
 */
export const dictionarySettings = pgTable("dictionary_settings", {
  siteId: uuid()
    .primaryKey()
    .references(() => sites.id, { onDelete: "cascade" }),
  voiceUk: text(),
  voiceUs: text(),
  /** The speech provider the API runs with ("elevenlabs", or "fake" on the test stack). */
  provider: text(),
  paused: boolean().notNull().default(false),
  charactersUsed: integer(),
  charactersLimit: integer(),
  usageCheckedAt: timestamp({ withTimezone: true }),
  updatedAt: updatedAt(),
  /**
   * Word details (ADR 0045): how many more chunks (10 words each) the local AI may make before an admin approves the
   * next batch. 0: waiting for approval.
   */
  detailsChunksLeft: integer().notNull().default(0),
});

/**
 * Spoken phrases (ADR 0015): Lexical Vocabulary items said aloud, in the site's UK and US voices, once per site.
 * The key is the text as said ("far-reaching consequences"; a structure says its example from the text), so any
 * lesson with the same phrase reuses the sound. Single words use their Quick dictionary entry instead.
 */
export const dictionaryPhrases = pgTable(
  "dictionary_phrases",
  {
    id: id(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    /** What's said. */
    text: text().notNull(),
    /** Lowercased, spaces tidied: one phrase per site. */
    key: text().notNull(),
    audioUkAssetId: uuid().references(() => mediaAssets.id, { onDelete: "set null" }),
    audioUsAssetId: uuid().references(() => mediaAssets.id, { onDelete: "set null" }),
    audioProvider: text(),
    audioError: text(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("dictionary_phrases_key").on(t.siteId, t.key),
    check("dictionary_phrases_text", sql`length(${t.text}) between 1 and 600`),
  ]
);
