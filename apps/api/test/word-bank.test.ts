import { schema } from "@english/database";
import { testDatabaseUrl } from "@english/database/testing";
import { and, eq } from "drizzle-orm";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addWordBank, csvFields, guessPos, readWordBank, type BankWord } from "../src/modules/dictionary/word-bank";
import { createHarness, type Harness } from "./helpers";

// The word bank (ADR 0045): NGSL and NAWL words in the Quick dictionary before any lesson uses them.

const ngsl = (word: string, definition: string): BankWord => ({ rank: 1, list: "ngsl", word, pos: null, definition });

describe("the word bank's lists", () => {
  it("reads both lists, everyday words first, NAWL's after 3000, without its prefixes", () => {
    const bank = readWordBank(resolve(__dirname, "../assets/word-bank"));
    const everyday = bank.filter((w) => w.list === "ngsl");
    const academic = bank.filter((w) => w.list === "nawl");
    expect(everyday).toHaveLength(2809);
    expect(everyday[0]).toMatchObject({ rank: 1, word: "the" });
    expect(academic.length).toBeGreaterThan(900);
    expect(academic.every((w) => w.rank > 3000 && !w.word.endsWith("-"))).toBe(true);
    expect(academic.find((w) => w.word === "obtain")).toMatchObject({ pos: "verb" });
  });

  it("reads quoted CSV fields", () => {
    expect(csvFields('1,email,"a system, for ""messages"""')).toEqual(["1", "email", 'a system, for "messages"']);
  });

  it("guesses the part of speech a word is taught as, from its definition and what Wiktionary has", () => {
    expect(guessPos(ngsl("run", "to move your legs faster than walking"), ["noun", "verb"])).toBe("verb");
    expect(guessPos(ngsl("company", "a business that sells things or provides services"), ["noun", "verb"])).toBe(
      "noun"
    );
    expect(guessPos(ngsl("happy", "feeling or showing pleasure"), ["adj"])).toBe("adj");
    expect(guessPos(ngsl("quickly", "at a fast speed"), ["adj", "adv"])).toBe("adv");
    expect(guessPos(ngsl("the", "used to refer to something already mentioned"), ["det", "adv"])).toBe("det");
    expect(guessPos(ngsl("of", "belonging to"), ["prep"])).toBe("prep");
    expect(guessPos({ ...ngsl("obtain", "To be given"), list: "nawl", pos: "verb" }, ["verb"])).toBe("verb");
    expect(guessPos(ngsl("zzz", "nothing"), [])).toBeNull();
  });
});

describe.skipIf(!testDatabaseUrl)("adding the word bank", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
    await h.t.db.insert(schema.dictionaryReference).values([
      { word: "decide", pos: "verb", definition: "To resolve.", translations: { fr: ["décider"] } },
      { word: "company", pos: "noun", definition: "A business.", translations: {} },
      { word: "company", pos: "verb", definition: "To accompany.", translations: {} },
    ]);
    // Already in the dictionary from a lesson, corrected by an editor.
    await h.t.db
      .insert(schema.dictionaryEntries)
      .values({ siteId: h.a.siteId, word: "company", pos: "noun", definition: "An editor's meaning." });
  }, 60_000);
  afterAll(async () => h?.drop());

  it("adds new words, marks words it already has (keeping an editor's meaning), and skips unknown ones", async () => {
    const result = await addWordBank(h.t.db, null, h.a.siteId, [
      { rank: 5, list: "ngsl", word: "company", pos: null, definition: "a business that sells things" },
      { rank: 9, list: "ngsl", word: "decide", pos: null, definition: "to make a choice" },
      { rank: 3001, list: "nawl", word: "zeugma", pos: "n", definition: "a figure of speech" },
    ]);
    expect(result).toEqual({ added: 1, updated: 1, skipped: ["zeugma"] });
    const rows = await h.t.db
      .select()
      .from(schema.dictionaryEntries)
      .where(eq(schema.dictionaryEntries.siteId, h.a.siteId));
    const company = rows.find((r) => r.word === "company");
    expect(company).toMatchObject({
      definition: "An editor's meaning.",
      commonRank: 5,
      commonList: "ngsl",
      commonDefinition: "a business that sells things",
    });
    expect(rows.find((r) => r.word === "decide")).toMatchObject({
      pos: "verb",
      definition: "To resolve.",
      commonRank: 9,
      translations: { fr: { text: "décider", source: "wiktionary" } },
    });
    // Adding it again changes nothing.
    expect(
      await addWordBank(h.t.db, null, h.a.siteId, [
        { rank: 5, list: "ngsl", word: "company", pos: null, definition: "" },
      ])
    ).toEqual({ added: 0, updated: 1, skipped: [] });
    const [audit] = await h.t.db
      .select()
      .from(schema.auditEvents)
      .where(
        and(eq(schema.auditEvents.siteId, h.a.siteId), eq(schema.auditEvents.action, "dictionary.word_bank_added"))
      );
    expect(audit).toBeDefined();
  });
});
