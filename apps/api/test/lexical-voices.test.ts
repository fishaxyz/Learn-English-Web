import { schema } from "@english/database";
import { testDatabaseUrl } from "@english/database/testing";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isSingleWord, spokenText } from "../src/modules/dictionary/service";
import type { RichTextDocument } from "../src/modules/rich-text";
import { createHarness, type Harness } from "./helpers";

// Lexical Vocabulary items said aloud (ADR 0015): published items become the site's spoken phrases, voiced once in
// UK and US with the Quick dictionary's words; a single word uses its dictionary entry. This test plays the worker.

describe("what an item says", () => {
  it("is the item, or a structure's example from the text", () => {
    const item = (kind: string, text: string, examples: { text: string; inText?: boolean }[] = []) => ({
      kind,
      text,
      examples,
    });
    expect(spokenText(item("COLLOCATION", "far-reaching  consequences"))).toBe("far-reaching consequences");
    expect(
      spokenText(
        item("STRUCTURE", "Only recently have + S + V3", [
          { text: "Only recently have governments acted." },
          { text: "...Only recently have ecologists begun to care.", inText: true },
        ])
      )
    ).toBe("Only recently have ecologists begun to care.");
    expect(spokenText(item("STRUCTURE", "As + sb + puts it", []))).toBe("As");
    expect([isSingleWord("disrupt"), isSingleWord("well-being"), isSingleWord("rely on")]).toEqual([true, true, false]);
  });
});

const CREATE = `mutation($input: CreateResourceInput!) { createResource(input: $input) { id localizations { id } } }`;
const DRAFT = `query($id: ID!) { editorialResource(id: $id) { localizations { draft { lockVersion lexicalItems { id kind } } } } }`;
const SHEET = `mutation($loc: ID!, $sheet: String!) { addLexicalSheet(localizationId: $loc, sheet: $sheet, language: "vi") { added } }`;
const APPROVE = `mutation($loc: ID!, $items: [LexicalItemApproval!]!) { approveLexicalItems(localizationId: $loc, items: $items) }`;
const PUBLISH_NOW = `mutation($id: ID!, $v: Int!) { publishNow(localizationId: $id, lockVersion: $v) { id } }`;
const CLAIM = `mutation($types: [String!]!) { claimJob(types: $types) { id type payload claimToken } }`;
const COMPLETE = `mutation($job: ID!, $token: String!, $result: JobPayload!) {
  completeJob(jobId: $job, claimToken: $token, result: $result) }`;
const UPLOAD = `mutation($job: ID!, $token: String!, $type: String!) {
  createJobUpload(jobId: $job, claimToken: $token, contentType: $type) { objectKey uploadUrl } }`;
const LESSON = `query($slug: String!) { resourceBySlug(kind: READING, slug: $slug) { ... on ReadingResource {
  lexicalItems { text audioUk audioUs } } } }`;

const TEXT =
  "That rhythm has been disrupted. It has far-reaching consequences. Only recently have ecologists begun to care.";
const VOCABULARY = `A. Vocabulary
1. disrupt (v) – làm gián đoạn
to interrupt
B. Phrases
2. far-reaching consequences (phr) – hậu quả sâu rộng
D. Useful structures
3. Only recently have + S + V3 – Chỉ gần đây
Use: inversion for emphasis
Example: Only recently have ecologists begun to care.`;

type Job = { id: string; type: string; claimToken: string; payload: Record<string, unknown> };

describe.skipIf(!testDatabaseUrl)("Lexical Vocabulary voices", () => {
  let h: Harness;
  let server: Server;
  let origin: string;
  const owner = () => ({ token: h.people.ownerA.token });
  const local = (url: string) => url.replace("http://media.test", origin);
  const claim = async (type: string) =>
    (await h.gql(CLAIM, { types: [type] }, { worker: true })).data?.claimJob as Job | null;
  const complete = (job: Job, result: object) =>
    h.gql(COMPLETE, { job: job.id, token: job.claimToken, result }, { worker: true });

  beforeAll(async () => {
    h = await createHarness();
    server = createServer(h.handler).listen(0);
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await h.t.db
      .insert(schema.dictionaryReference)
      .values({ word: "disrupt", pos: "verb", definition: "To interrupt.", translations: { vi: ["làm gián đoạn"] } });
    for (let job = await claim("dictionary.words"); job; job = await claim("dictionary.words")) {
      await complete(job, { words: [] });
    }
  }, 60_000);
  afterAll(async () => {
    server?.close();
    await h?.drop();
  });

  it("voices each published item once (UK and US); a single word uses its dictionary entry", async () => {
    const created = await h.gql(
      CREATE,
      {
        input: {
          siteId: h.a.siteId,
          kind: "READING",
          slug: "voices",
          title: "Voices",
          body: {
            type: "doc",
            content: [{ type: "paragraph", attrs: { id: "para-1" }, content: [{ type: "text", text: TEXT }] }],
          } satisfies RichTextDocument,
        },
      },
      owner()
    );
    const { id, localizations } = created.data?.createResource as { id: string; localizations: { id: string }[] };
    const loc = localizations[0]!.id;
    expect((await h.gql(SHEET, { loc, sheet: VOCABULARY }, owner())).errors).toBeUndefined();
    const draft = async () =>
      (
        (await h.gql(DRAFT, { id }, owner())).data?.editorialResource as {
          localizations: { draft: { lockVersion: number; lexicalItems: { id: string; kind: string }[] } }[];
        }
      ).localizations[0]!.draft;
    await h.gql(
      APPROVE,
      { loc, items: (await draft()).lexicalItems.map((i) => ({ id: i.id, kind: i.kind })) },
      owner()
    );
    expect((await h.gql(PUBLISH_NOW, { id: loc, v: (await draft()).lockVersion }, owner())).errors).toBeUndefined();

    // The lesson's words (the worker's spaCy): "disrupted" is the word disrupt.
    const words = (await claim("dictionary.words"))!;
    await complete(words, {
      words: [
        { blockId: "para-1", start: 21, end: 30, surface: "disrupted", lemma: "disrupt", pos: "verb", form: null },
      ],
    });
    for (let job = await claim("dictionary.translate"); job; job = await claim("dictionary.translate")) {
      await complete(job, { ai: true, items: [] });
    }

    // The phrases are voiced (queued at publishing), then the word disrupt (once the worker found the words).
    const said: string[][] = [];
    for (let voice = await claim("dictionary.voice"); voice; voice = await claim("dictionary.voice")) {
      const items = (voice.payload as { items: { entryId: string; word: string; accent: string; target: string }[] })
        .items;
      said.push(...items.map((i) => [i.word, i.accent, i.target]));
      const files = [];
      for (const item of items) {
        const made = await h.gql(
          UPLOAD,
          { job: voice.id, token: voice.claimToken, type: "audio/wav" },
          { worker: true }
        );
        const { objectKey, uploadUrl } = made.data?.createJobUpload as { objectKey: string; uploadUrl: string };
        const bytes = Buffer.alloc(600, item.word.length);
        await fetch(local(uploadUrl), { method: "PUT", headers: { "content-type": "audio/wav" }, body: bytes });
        files.push({
          entryId: item.entryId,
          accent: item.accent,
          objectKey,
          mimeType: "audio/wav",
          bytes: 600,
          checksumSha256: createHash("sha256").update(bytes).digest("hex"),
          durationMs: 400,
        });
      }
      const done = await complete(voice, { provider: "elevenlabs", usage: null, paused: false, files, failed: [] });
      expect(done.errors).toBeUndefined();
    }
    expect(said.sort()).toEqual(
      [
        ["Only recently have ecologists begun to care.", "uk", "phrase"],
        ["Only recently have ecologists begun to care.", "us", "phrase"],
        ["disrupt", "uk", "entry"],
        ["disrupt", "us", "entry"],
        ["far-reaching consequences", "uk", "phrase"],
        ["far-reaching consequences", "us", "phrase"],
      ].sort()
    );

    // Learners: each item's sounds; the links play.
    const lesson = (await h.gql(LESSON, { slug: "voices" })).data?.resourceBySlug as {
      lexicalItems: { text: string; audioUk: string | null; audioUs: string | null }[];
    };
    expect(lesson.lexicalItems.map((i) => [i.text, Boolean(i.audioUk), Boolean(i.audioUs)])).toEqual([
      ["disrupt", true, true],
      ["far-reaching consequences", true, true],
      ["Only recently have + S + V3", true, true],
    ]);
    expect((await fetch(local(lesson.lexicalItems[1]!.audioUs!))).status).toBe(200);
  });
});
