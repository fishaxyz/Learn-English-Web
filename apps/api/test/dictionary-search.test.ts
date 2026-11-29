import { schema } from "@english/database";
import { testDatabaseUrl } from "@english/database/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { baseForms } from "../src/modules/dictionary/search";
import { createHarness, type Harness } from "./helpers";

// The Dictionary page (ADR 0016): the whole reference dictionary to search, with the site's own words (sounds,
// corrections, lessons) where it has them.

describe("base forms of a typed word", () => {
  it("covers common endings", () => {
    expect(baseForms("disrupted")).toEqual(expect.arrayContaining(["disrupt"]));
    expect(baseForms("studies")).toEqual(expect.arrayContaining(["study"]));
    expect(baseForms("running")).toEqual(expect.arrayContaining(["run"]));
    expect(baseForms("stopped")).toEqual(expect.arrayContaining(["stop"]));
    expect(baseForms("used")).toEqual(expect.arrayContaining(["use"]));
    expect(baseForms("relied on")).toEqual(expect.arrayContaining(["rely on"]));
  });
});

const SEARCH = `query($q: String!, $ours: Boolean) { dictionarySearch(query: $q, ours: $ours) {
  word pos definition translations { language text source } audioUk lessons { title slug } } }`;
const CREATE = `mutation($input: CreateResourceInput!) { createResource(input: $input) { id localizations { id } } }`;
const DRAFT = `query($id: ID!) { editorialResource(id: $id) { localizations { draft { lockVersion } } } }`;
const PUBLISH_NOW = `mutation($id: ID!, $v: Int!) { publishNow(localizationId: $id, lockVersion: $v) { id } }`;
const CLAIM = `mutation($types: [String!]!) { claimJob(types: $types) { id payload claimToken } }`;
const COMPLETE = `mutation($job: ID!, $token: String!, $result: JobPayload!) {
  completeJob(jobId: $job, claimToken: $token, result: $result) }`;

type Word = { word: string; pos: string; definition: string; translations: unknown[]; lessons: unknown[] };

describe.skipIf(!testDatabaseUrl)("the Dictionary page", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
    await h.t.db.insert(schema.dictionaryReference).values([
      { word: "disrupt", pos: "verb", definition: "To interrupt.", translations: { vi: ["làm gián đoạn"] } },
      { word: "disruption", pos: "noun", definition: "An interruption." },
      { word: "disruptive", pos: "adj", definition: "Causing disruption." },
      { word: "dis", pos: "verb", definition: "To disrespect." },
      { word: "glow", pos: "noun", definition: "A light." },
    ]);
  }, 60_000);
  afterAll(async () => h?.drop());

  const search = async (q: string, ours = false) =>
    ((await h.gql(SEARCH, { q, ours })).data?.dictionarySearch ?? []) as Word[];

  it("finds words by their beginning, the exact word first, and the base word of a typed form", async () => {
    expect((await search("disrupt")).map((w) => w.word)).toEqual(["disrupt", "disruption", "disruptive"]);
    expect((await search("Disrupted")).map((w) => w.word)[0]).toBe("disrupt");
    expect((await search("dis")).map((w) => w.word)[0]).toBe("dis");
    expect(await search("%")).toEqual([]); // not a wildcard
    expect(await search("  ")).toEqual([]);
    const [disrupt] = await search("disrupt");
    expect(disrupt).toMatchObject({
      pos: "verb",
      definition: "To interrupt.",
      translations: [{ language: "vi", text: "làm gián đoạn", source: "WIKTIONARY" }],
      lessons: [],
    });
  });

  it("shows the site's own words: corrections, and the lessons that use them; `ours` lists only those", async () => {
    // A lesson uses "glow": its words are added (this test plays the worker).
    for (
      let job = (await h.gql(CLAIM, { types: ["dictionary.words"] }, { worker: true })).data?.claimJob as {
        id: string;
        claimToken: string;
      } | null;
      job;
      job = (await h.gql(CLAIM, { types: ["dictionary.words"] }, { worker: true })).data?.claimJob as typeof job
    ) {
      await h.gql(COMPLETE, { job: job.id, token: job.claimToken, result: { words: [] } }, { worker: true });
    }
    const owner = { token: h.people.ownerA.token };
    const created = await h.gql(
      CREATE,
      {
        input: {
          siteId: h.a.siteId,
          kind: "READING",
          slug: "glow",
          title: "A Glow",
          body: {
            type: "doc",
            content: [{ type: "paragraph", attrs: { id: "para-1" }, content: [{ type: "text", text: "A glow." }] }],
          },
        },
      },
      owner
    );
    expect(created.errors).toBeUndefined();
    const { id, localizations } = created.data?.createResource as { id: string; localizations: { id: string }[] };
    const v = (
      (await h.gql(DRAFT, { id }, owner)).data?.editorialResource as {
        localizations: { draft: { lockVersion: number } }[];
      }
    ).localizations[0]!.draft.lockVersion;
    await h.gql(PUBLISH_NOW, { id: localizations[0]!.id, v }, owner);
    const job = (await h.gql(CLAIM, { types: ["dictionary.words"] }, { worker: true })).data?.claimJob as {
      id: string;
      claimToken: string;
    };
    await h.gql(
      COMPLETE,
      {
        job: job.id,
        token: job.claimToken,
        result: {
          words: [{ blockId: "p", start: 2, end: 6, surface: "glow", lemma: "glow", pos: "noun", form: null }],
        },
      },
      { worker: true }
    );
    await h.t.db
      .update(schema.dictionaryEntries)
      .set({ definition: "A soft light.", translations: { vi: { text: "ánh sáng dịu", source: "editor" } } })
      .where(eq(schema.dictionaryEntries.word, "glow"));

    const [glow] = await search("glow");
    expect(glow).toMatchObject({
      definition: "A soft light.",
      translations: [{ language: "vi", text: "ánh sáng dịu", source: "EDITOR" }],
      lessons: [{ title: "A Glow", slug: "glow" }],
    });
    expect((await search("d", true)).map((w) => w.word)).toEqual([]); // no "d" words from lessons
    expect((await search("gl", true)).map((w) => w.word)).toEqual(["glow"]);
  });
});
