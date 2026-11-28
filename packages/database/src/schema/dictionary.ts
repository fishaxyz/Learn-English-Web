import { sql } from "drizzle-orm";
import { check, index, jsonb, pgTable, primaryKey, text } from "drizzle-orm/pg-core";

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
    /** noun, verb, adj, adv, prep, conj, pron, det, intj, num, particle. */
    pos: text().notNull(),
    ipaUk: text(),
    ipaUs: text(),
    /** The most common meaning, short. */
    definition: text(),
    /** The translations of the most common meaning, by language: { vi: ["làm gián đoạn"], fr: [...] }. */
    translations: jsonb().$type<Record<string, string[]>>().notNull().default({}),
  },
  (t) => [
    primaryKey({ name: "dictionary_reference_pk", columns: [t.word, t.pos] }),
    index("dictionary_reference_lower_word").on(sql`lower(${t.word})`),
    check("dictionary_reference_word", sql`length(${t.word}) between 1 and 100`),
  ]
);
