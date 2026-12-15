import { schema } from "@english/database";
import { testDatabaseUrl } from "@english/database/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { codeOf, createHarness, type Harness } from "./helpers";

// Word details (ADR 0044): Wiktionary's meanings, synonyms and word family are the candidates; the local AI (played
// here) picks the ones that fit and writes the examples; learners see them on the Dictionary page at once.

const MAKE = `mutation($site: ID!, $entry: ID, $retry: Boolean) {
  makeDictionaryDetails(siteId: $site, entryId: $entry, retryFailed: $retry) { total done failed working } }`;
const CLAIM = `mutation($types: [String!]!) { claimJob(types: $types) { id type payload claimToken } }`;
const COMPLETE = `mutation($job: ID!, $token: String!, $result: JobPayload!) {
  completeJob(jobId: $job, claimToken: $token, result: $result) }`;
const SEARCH = `query($q: String!) { dictionarySearch(query: $q) { word pos definition details {
  meanings { definition example { text start end } } family { word pos example { text start end } }
  synonyms { word example { text start end } } } } }`;
const OVERVIEW = `query($site: ID!) { dictionaryOverview(siteId: $site) { details { total done failed working } } }`;

type Job = { id: string; type: string; claimToken: string; payload: { items: Record<string, unknown>[] } };
const at = (text: string, word: string) => ({ text, start: text.indexOf(word), end: text.indexOf(word) + word.length });

describe.skipIf(!testDatabaseUrl)("word details", () => {
  let h: Harness;
  const owner = () => ({ token: h.people.ownerA.token });
  const claim = async () =>
    (await h.gql(CLAIM, { types: ["dictionary.details"] }, { worker: true })).data?.["claimJob"] as Job | null;
  const complete = (job: Job, result: unknown) =>
    h.gql(COMPLETE, { job: job.id, token: job.claimToken, result }, { worker: true });
  let decide = "";

  beforeAll(async () => {
    h = await createHarness();
    const t = (word: string) => ({ word, pos: "noun", definition: `${word}.`, translations: { fr: [word] } });
    await h.t.db.insert(schema.dictionaryReference).values([
      {
        word: "decide",
        pos: "verb",
        definition: "To resolve; to choose, determine, or settle.",
        translations: { fr: ["décider"] },
        senses: ["To resolve; to choose, determine, or settle.", "To make a judgment."],
        synonyms: ["choose", "pick", "posken"],
        family: ["decision", "decisive", "decided", "deciding", "decidophobia", "accord"],
      },
      { ...t("decisive"), pos: "adj", family: ["decisively", "indecisive"] },
      { ...t("decisively"), pos: "adv" },
      { ...t("indecisive"), pos: "adj" },
      t("decision"),
      { ...t("decided"), pos: "adj" },
      { ...t("deciding"), pos: "adj" },
      t("choose"),
      t("pick"),
      t("accord"),
      // In the dictionary, but Wiktionary translates neither: rare.
      { word: "posken", pos: "verb", definition: "To decide.", translations: {} },
      { word: "decidophobia", pos: "noun", definition: "Fear of deciding.", translations: {} },
    ]);
    const [entry] = await h.t.db
      .insert(schema.dictionaryEntries)
      .values({
        siteId: h.a.siteId,
        word: "decide",
        pos: "verb",
        definition: "To resolve; to choose, determine, or settle.",
      })
      .returning();
    decide = entry!.id;
    // Not an everyday word: no details are made for it.
    await h.t.db.insert(schema.dictionaryEntries).values({ siteId: h.a.siteId, word: "the", pos: "det" });
  }, 60_000);
  afterAll(async () => h?.drop());

  it("sends the AI the meanings and only common candidates: synonyms, and family sharing the word's first letters", async () => {
    const made = await h.gql(MAKE, { site: h.a.siteId }, owner());
    expect(made.errors).toBeUndefined();
    expect(made.data?.["makeDictionaryDetails"]).toEqual({ total: 1, done: 0, failed: 0, working: true });
    const job = (await claim())!;
    expect(job.payload.items).toEqual([
      {
        entryId: decide,
        word: "decide",
        pos: "verb",
        meanings: ["To resolve; to choose, determine, or settle.", "To make a judgment."],
        synonyms: ["choose", "pick"],
        // The family's family too (decisive → decisively, indecisive); not "accord", the untranslated "decidophobia", or
        // its own grammar forms ("decided", "deciding").
        family: ["decision", "decisive", "decisively", "indecisive"],
      },
    ]);

    const first = "She took a week to decide where to study.";
    const result = {
      ai: true,
      model: "qwen3-14b",
      items: [
        {
          entryId: decide,
          meanings: [
            { definition: "To resolve; to choose, determine, or settle.", example: at(first, "decide") },
            { definition: "To make a judgment.", example: { text: "Too short", start: 0, end: 40 } },
          ],
          synonyms: [
            { word: "choose", example: at("She took a week to choose where to study.", "choose") },
            // Not a candidate: dropped.
            { word: "settle", example: at("She took a week to settle where to study.", "settle") },
          ],
          family: [{ word: "decision", pos: "noun", example: at("Her decision surprised us.", "decision") }],
        },
      ],
    };
    expect((await complete(job, result)).errors).toBeUndefined();

    const found = await h.gql(SEARCH, { q: "decide" });
    const word = (found.data?.["dictionarySearch"] as { word: string; details: unknown }[]).find(
      (w) => w.word === "decide"
    );
    expect(word?.details).toEqual({
      meanings: [{ definition: "To resolve; to choose, determine, or settle.", example: at(first, "decide") }],
      synonyms: [{ word: "choose", example: at("She took a week to choose where to study.", "choose") }],
      family: [{ word: "decision", pos: "noun", example: at("Her decision surprised us.", "decision") }],
    });
    // Every word has them: nothing more is queued.
    expect(await claim()).toBeNull();
    const overview = await h.gql(OVERVIEW, { site: h.a.siteId }, owner());
    expect(overview.data?.["dictionaryOverview"]).toEqual({
      details: { total: 1, done: 1, failed: 0, working: false },
    });
  });

  it("keeps the AI's work over the test stack's stand-ins, and a word it can't do until asked again", async () => {
    await h.gql(MAKE, { site: h.a.siteId, entry: decide }, owner());
    const fakeJob = (await claim())!;
    await complete(fakeJob, { ai: true, items: [{ entryId: decide, error: "No meaning with a usable example." }] });
    const [row] = await h.t.db.select().from(schema.dictionaryEntries).where(eq(schema.dictionaryEntries.id, decide));
    expect(row?.details).toBeNull();
    expect(row?.detailsError).toBe("No meaning with a usable example.");
    expect((await h.gql(OVERVIEW, { site: h.a.siteId }, owner())).data?.["dictionaryOverview"]).toEqual({
      details: { total: 1, done: 0, failed: 1, working: false },
    });

    await h.gql(MAKE, { site: h.a.siteId, retry: true }, owner());
    const again = (await claim())!;
    expect(again.payload.items).toHaveLength(1);
    const example = at("We must decide today.", "decide");
    await complete(again, {
      ai: true,
      fake: true,
      items: [{ entryId: decide, meanings: [{ definition: "x", example }], synonyms: [], family: [] }],
    });
    const [saved] = await h.t.db.select().from(schema.dictionaryEntries).where(eq(schema.dictionaryEntries.id, decide));
    expect(saved?.details?.source).toBe("fake");
    expect(saved?.detailsError).toBeNull();
  });

  it("lets editors (not viewers) start them", async () => {
    expect(codeOf(await h.gql(MAKE, { site: h.a.siteId }, { token: h.people.viewerA.token }))).toBe("FORBIDDEN");
    expect(codeOf(await h.gql(MAKE, { site: h.a.siteId }))).toBe("UNAUTHENTICATED");
  });
});
