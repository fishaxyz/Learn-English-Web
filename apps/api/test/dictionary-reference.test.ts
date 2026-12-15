import { schema } from "@english/database";
import { testDatabaseUrl } from "@english/database/testing";
import { asc } from "drizzle-orm";
import { Readable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  importReference,
  ipaDict,
  phraseIpa,
  referenceRow,
  type WiktionaryEntry,
} from "../src/modules/dictionary/reference";
import { createHarness, type Harness } from "./helpers";

// The Quick dictionary's reference data (ADR 0014): what a card needs, read from Wiktionary's English extract.

const book: WiktionaryEntry = {
  word: "book",
  pos: "verb",
  lang_code: "en",
  sounds: [
    {},
    { tags: ["Australia", "General-American", "Received-Pronunciation"], ipa: "/bʊk/" },
    { tags: ["British", "Southern", "Standard"], ipa: "/bɵk/" },
  ],
  senses: [
    { glosses: ["To reserve (something) for future use."], tags: ["transitive"] },
    { glosses: ["To write down, to register or record in a book."], tags: ["transitive"] },
  ],
  translations: [
    { lang_code: "fr", word: "réserver", sense: "to reserve" },
    { lang_code: "de", word: "buchen", sense: "to reserve" },
    { lang_code: "de", word: "reservieren", sense: "to reserve" },
    { lang_code: "vi", word: "đặt chỗ", sense: "to reserve" },
    { lang_code: "vi", word: "giữ chỗ", sense: "to reserve" },
    { lang_code: "vi", word: "ghi", sense: "to write down" },
  ],
};

describe("a Wiktionary entry", () => {
  it("keeps the IPA, the most common meaning and its translations", () => {
    expect(referenceRow(book)).toEqual({
      word: "book",
      pos: "verb",
      ipaUk: "/bʊk/",
      ipaUs: "/bʊk/",
      definition: "To reserve (something) for future use.",
      translations: { vi: ["đặt chỗ", "giữ chỗ"], fr: ["réserver"], de: ["buchen", "reservieren"] },
      senses: ["To reserve (something) for future use.", "To write down, to register or record in a book."],
      synonyms: [],
      family: [],
    });
  });

  it("keeps the candidates for word details: meanings, everyday synonyms and single-word family (ADR 0044)", () => {
    const row = referenceRow({
      word: "decide",
      pos: "verb",
      senses: [
        { glosses: ["To resolve; to settle."], synonyms: [{ word: "settle" }, { word: "posken", tags: ["obsolete"] }] },
        { glosses: ["An old meaning."], tags: ["obsolete"], synonyms: [{ word: "deem" }] },
        {
          glosses: ["To make a judgment."],
          synonyms: [{ word: "make a decision" }, { word: "make up one's mind" }, { word: "choose" }],
        },
      ],
      synonyms: [{ word: "choose" }, { word: "decide" }, { word: "Determine" }],
      related: [{ word: "decision" }, { word: "decisive" }],
      derived: [{ word: "decide on" }, { word: "undecide" }, { word: "decidability" }],
    });
    expect(row).toMatchObject({
      senses: ["To resolve; to settle.", "To make a judgment."],
      // Not old ones, the word itself, names, or phrases of more than three words.
      synonyms: ["settle", "make a decision", "choose"],
      // Single words only ("decide on" is a phrase).
      family: ["decision", "decisive", "undecide", "decidability"],
    });
  });

  it("takes the translations of the card's own meaning, which Wiktionary keeps with each meaning", () => {
    const row = referenceRow({
      word: "free",
      pos: "adj",
      senses: [
        { glosses: ["An old meaning."], tags: ["obsolete"], translations: [{ lang_code: "vi", word: "cổ" }] },
        {
          glosses: ["Unconstrained."],
          translations: [
            { lang_code: "fr", word: "libre" },
            { lang_code: "vi", word: "tự do" },
          ],
        },
        { glosses: ["Costing nothing."], translations: [{ lang_code: "de", word: "kostenlos" }] },
      ],
      translations: [{ lang_code: "de", word: "frei", sense: "unconstrained" }],
    });
    expect(row).toMatchObject({
      definition: "Unconstrained.",
      translations: { vi: ["tự do"], fr: ["libre"], de: ["kostenlos"] },
    });
  });

  it("prefers UK and US pronunciations over regional ones, and skips old or rare meanings", () => {
    const row = referenceRow({
      word: "tomato",
      pos: "noun",
      sounds: [
        { ipa: "/təˈmɑː.təʊ/", tags: ["Northern-England"] },
        { ipa: "/təˈmeɪ.toʊ/", tags: ["General-American"] },
        { ipa: "/təˈmɑː.təʊ/", tags: ["Received-Pronunciation"] },
      ],
      senses: [
        { glosses: ["An old meaning."], tags: ["obsolete"] },
        { glosses: ["A widely cultivated plant with edible fruit."] },
      ],
    });
    expect(row).toMatchObject({
      ipaUk: "/təˈmɑː.təʊ/",
      ipaUs: "/təˈmeɪ.toʊ/",
      definition: "A widely cultivated plant with edible fruit.",
      translations: {},
    });
  });

  it("shortens a long meaning to its first clause", () => {
    const long =
      "A large naturally occurring community of flora and fauna occupying a major habitat; especially one that is studied by scientists over many years in great detail.";
    expect(referenceRow({ word: "biome", pos: "noun", senses: [{ glosses: [long] }] })?.definition).toBe(
      "A large naturally occurring community of flora and fauna occupying a major habitat"
    );
  });

  it("keeps phrases of up to four words, but not nouns (ADR 0018)", () => {
    const gloss = (word: string, pos: string) => referenceRow({ word, pos, senses: [{ glosses: ["x"] }] })?.word;
    expect(gloss("rely on", "verb")).toBe("rely on");
    expect(gloss("look forward to", "verb")).toBe("look forward to");
    expect(gloss("in terms of", "prep_phrase")).toBe("in terms of");
    expect(referenceRow({ word: "at the end of", pos: "phrase", senses: [{ glosses: ["x"] }] })?.pos).toBe("phrase");
    expect(gloss("climate change", "noun")).toBeUndefined();
    expect(gloss("it is what it is", "phrase")).toBeUndefined(); // five words
    // Phrases that match ordinary text more than they mean themselves.
    expect(gloss("on the", "phrase")).toBeUndefined();
    expect(gloss("make it", "verb")).toBeUndefined();
    expect(gloss("of the world", "phrase")).toBeUndefined();
    expect(gloss("rather than", "prep")).toBe("rather than");
    // Wiktionary's "just its words" entries.
    const literal = {
      word: "may be",
      pos: "adv",
      senses: [{ glosses: ["Used other than figuratively or idiomatically: see may, be."] }],
    };
    expect(referenceRow(literal)).toBeNull();
  });

  it("gives a phrase its most translated meaning, which Wiktionary may list after the literal one", () => {
    const senses = [
      { glosses: ["To hold while moving it out."], tags: ["transitive"] },
      { glosses: ["To fulfill."], tags: ["idiomatic", "transitive"] },
      { glosses: ["To execute or perform."], tags: ["transitive"] },
    ];
    const t = (sense: string, lang_code: string, word: string) => ({ sense, lang_code, word });
    const translations = [
      t("to hold (something) while moving it out", "vi", "mang ra"),
      t("to fulfill — see also fulfill, realize", "vi", "thực hiện"),
      t("to fulfill — see also fulfill, realize", "fr", "accomplir"),
    ];
    expect(referenceRow({ word: "carry out", pos: "verb", senses, translations })).toMatchObject({
      definition: "To fulfill.",
      translations: { vi: ["thực hiện"], fr: ["accomplir"] },
    });
    // Without translation tables, the first idiomatic meaning.
    expect(referenceRow({ word: "carry out", pos: "verb", senses })?.definition).toBe("To fulfill.");
    // "switch off": the device, not the idiom "to lose interest".
    const off = [
      { glosses: ["To stop or disable a device by turning a switch."], tags: ["transitive"] },
      { glosses: ["To lose interest."], tags: ["idiomatic"] },
    ];
    const offT = [t("turn switch to off position", "vi", "tắt"), t("turn switch to off position", "fr", "éteindre")];
    expect(referenceRow({ word: "switch off", pos: "verb", senses: off, translations: offT })?.definition).toBe(
      "To stop or disable a device by turning a switch."
    );
    // The full dump keeps translations with their meaning.
    const withTables = [
      { ...off[0]!, translations: [t("", "vi", "tắt"), t("", "fr", "éteindre")] },
      { ...off[1]!, translations: [t("", "fr", "décrocher")] },
    ];
    expect(referenceRow({ word: "switch off", pos: "verb", senses: withTables.reverse() })).toMatchObject({
      definition: "To stop or disable a device by turning a switch.",
      translations: { vi: ["tắt"], fr: ["éteindre"] },
    });
    // A single word keeps Wiktionary's order.
    expect(referenceRow({ word: "carry", pos: "verb", senses, translations })?.definition).toBe(
      "To hold while moving it out."
    );
  });

  it("makes a phrase's IPA from its words' when Wiktionary has none", () => {
    const ipa = new Map([
      ["rely", "/rɪˈlaɪ/"],
      ["on", "/ɒn/"],
    ]);
    expect(phraseIpa("rely on", ipa)).toBe("/rɪˈlaɪ ɒn/");
    expect(phraseIpa("rely upon", ipa)).toBeNull();
  });

  it("leaves out forms, names, noun phrases and other languages", () => {
    const form = { word: "disrupted", pos: "verb", senses: [{ glosses: ["simple past of disrupt"], form_of: [{}] }] };
    expect(referenceRow(form)).toBeNull();
    expect(referenceRow({ word: "London", pos: "name", senses: [{ glosses: ["A city."] }] })).toBeNull();
    expect(referenceRow({ word: "Marsh", pos: "noun", senses: [{ glosses: ["A surname."] }] })).toBeNull();
    expect(referenceRow({ word: "tip of the iceberg", pos: "noun", senses: [{ glosses: ["x"] }] })).toBeNull();
    expect(referenceRow({ word: "livre", pos: "noun", lang_code: "fr", senses: [{ glosses: ["book"] }] })).toBeNull();
  });

  it("reads ipa-dict's lines, keeping each word's first pronunciation", () => {
    expect([...ipaDict("disrupt\t/dɪsɹˈʌpt/\nread\t/ɹˈiːd/, /ɹˈɛd/\nread\t/x/\n")]).toEqual([
      ["disrupt", "/dɪsɹˈʌpt/"],
      ["read", "/ɹˈiːd/"],
    ]);
  });
});

describe.skipIf(!testDatabaseUrl)("importing the reference data", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  }, 60_000);
  afterAll(async () => h?.drop());

  it("replaces the data, keeps the first entry per word and part of speech, and fills IPA gaps", async () => {
    const lines = (entries: WiktionaryEntry[]) =>
      Readable.from([entries.map((e) => JSON.stringify(e)).join("\n") + "\nnot json\n"]);
    const ipa = { uk: new Map([["disrupt", "/dɪsɹˈʌpt/"]]), us: new Map<string, string>() };
    const first = await importReference(h.t.db, lines([book, { ...book, senses: [{ glosses: ["Second."] }] }]), ipa);
    expect(first).toEqual({ read: 3, kept: 2, rows: 1 });

    const result = await importReference(
      h.t.db,
      lines([
        { word: "disrupt", pos: "verb", senses: [{ glosses: ["To interrupt or impede."] }] },
        {
          word: "obstacle",
          pos: "noun",
          sounds: [{ ipa: "/ˈɒb.stə.kəl/" }],
          senses: [{ glosses: ["Something that impedes."] }],
        },
      ]),
      ipa
    );
    expect(result).toEqual({ read: 3, kept: 2, rows: 2 });
    const rows = await h.t.db.select().from(schema.dictionaryReference).orderBy(asc(schema.dictionaryReference.word));
    expect(rows.map((r) => [r.word, r.ipaUk, r.ipaUs])).toEqual([
      ["disrupt", "/dɪsɹˈʌpt/", null], // from ipa-dict
      ["obstacle", "/ˈɒb.stə.kəl/", "/ˈɒb.stə.kəl/"], // an untagged IPA serves both
    ]);
  });
});
