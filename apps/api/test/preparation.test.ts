import { testDatabaseUrl } from "@english/database/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RichTextDocument } from "../src/modules/rich-text";
import { setAutomaticPreparation } from "../src/modules/translations/prepare";
import { codeOf, createHarness, type Harness } from "./helpers";

// A reading's translation and grammar are made automatically (ADR 0032): saving the script queues the Vietnamese
// translation and Analysis Mode; when they're done, the chunk translations and chunk links follow. Everything is
// approved as it comes, and publishing waits until it's all made. This test plays the worker.

const CREATE = `mutation($input: CreateResourceInput!) { createResource(input: $input) { id localizations { id } } }`;
const CLAIM = (type: string) => `mutation { claimJob(types: ["${type}"]) { id payload claimToken } }`;
const COMPLETE = `mutation($job: ID!, $token: String!, $result: JobPayload!) { completeJob(jobId: $job, claimToken: $token, result: $result) }`;
const STATE = `query($id: ID!) { editorialResource(id: $id) { localizations { draft { lockVersion
  preparation { locale working sentences translated analysed unsure chunkable chunked usedLanguageModel } } } } }`;
const PUBLISH_NOW = `mutation($id: ID!, $v: Int!) { publishNow(localizationId: $id, lockVersion: $v) { id } }`;
const AGAIN = `mutation($loc: ID!) { prepareAgain(localizationId: $loc) }`;
const PUBLIC = `query($slug: String!) { resourceBySlug(kind: READING, slug: $slug) { ... on ReadingResource {
  translations { text } analysis { start } chunkTranslations { chunks { text } } } } }`;

const TEXT = "Birds sing. Lamps attract insects.";
const doc = (text: string): RichTextDocument => ({
  type: "doc",
  content: [{ type: "paragraph", attrs: { id: "para-1" }, content: [{ type: "text", text }] }],
});

type Job = { id: string; claimToken: string; payload: Record<string, unknown> };
type Preparation = {
  locale: string;
  working: boolean;
  sentences: number;
  translated: number;
  analysed: number;
  unsure: number;
  chunkable: number;
  chunked: number;
  usedLanguageModel: boolean | null;
};

describe.skipIf(!testDatabaseUrl)("automatic translation and grammar", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
    setAutomaticPreparation(true);
  }, 60_000);
  afterAll(async () => {
    setAutomaticPreparation(false);
    await h?.drop();
  });

  const owner = () => ({ token: h.people.ownerA.token });
  const claim = async (type: string) => (await h.gql(CLAIM(type), {}, { worker: true })).data?.claimJob as Job | null;
  const complete = (job: Job, result: unknown) =>
    h.gql(COMPLETE, { job: job.id, token: job.claimToken, result }, { worker: true });
  const create = async (slug: string) => {
    const created = await h.gql(
      CREATE,
      { input: { siteId: h.a.siteId, kind: "READING", slug, title: "Night birds", body: doc(TEXT) } },
      owner()
    );
    expect(created.errors).toBeUndefined();
    const r = created.data?.createResource as { id: string; localizations: { id: string }[] };
    return { id: r.id, loc: r.localizations[0]!.id };
  };
  const state = async (id: string) =>
    (
      (await h.gql(STATE, { id }, owner())).data?.editorialResource as {
        localizations: { draft: { lockVersion: number; preparation: Preparation } }[];
      }
    ).localizations[0]!.draft;

  it("makes the translation, the analysis, then the chunks, all approved; publishing waits until then", async () => {
    const { id, loc } = await create("night-birds");
    expect((await state(id)).preparation).toEqual({
      locale: "vi",
      working: true,
      sentences: 2,
      translated: 0,
      analysed: 0,
      unsure: 0,
      chunkable: 0,
      chunked: 0,
      usedLanguageModel: null,
    });
    const v = (await state(id)).lockVersion;
    expect(codeOf(await h.gql(PUBLISH_NOW, { id: loc, v }, owner()))).toBe("CONFLICT");

    // Analysis Mode first (spaCy): chunks wait for the translation that's coming.
    const analysis = (await claim("analysis.draft"))!;
    await complete(analysis, {
      sentences: [
        {
          blockId: "para-1",
          start: 0,
          parts: [
            { role: "S", start: 0, end: 5 },
            { role: "V", start: 6, end: 10 },
          ],
          clauses: [],
          unsure: false,
        },
        {
          blockId: "para-1",
          start: 12,
          parts: [
            { role: "S", start: 12, end: 17 },
            { role: "V", start: 18, end: 25 },
            { role: "O", start: 26, end: 33 },
          ],
          clauses: [],
          unsure: true,
        },
      ],
    });
    expect(await claim("translations.chunks")).toBeNull();
    expect((await state(id)).preparation).toMatchObject({ analysed: 2, unsure: 1, chunkable: 2, working: true });

    // Then the translation: the chunks and their links come next.
    const translate = (await claim("translations.translate"))!;
    expect(translate.payload).toMatchObject({ locale: "vi" });
    await complete(translate, {
      ai: true,
      items: [
        { blockId: "para-1", start: 0, text: "Chim hót." },
        { blockId: "para-1", start: 12, text: "Đèn thu hút côn trùng." },
      ],
    });
    const chunks = (await claim("translations.chunks"))!;
    expect((chunks.payload.sentences as { translation: string | null }[]).map((s) => s.translation)).toEqual([
      "Chim hót.",
      "Đèn thu hút côn trùng.",
    ]);
    await complete(chunks, {
      ai: true,
      items: [
        { blockId: "para-1", start: 0, texts: ["Chim", "hót"] },
        { blockId: "para-1", start: 12, texts: ["Đèn", "thu hút", "côn trùng"] },
      ],
    });
    const links = (await claim("translations.chunklinks"))!;
    await complete(links, { ai: true, items: [] });

    expect((await state(id)).preparation).toEqual({
      locale: "vi",
      working: false,
      sentences: 2,
      translated: 2,
      analysed: 2,
      unsure: 1,
      chunkable: 2,
      chunked: 2,
      usedLanguageModel: true,
    });
    const now = (await state(id)).lockVersion;
    expect((await h.gql(PUBLISH_NOW, { id: loc, v: now }, owner())).errors).toBeUndefined();
    const shown = (await h.gql(PUBLIC, { slug: "night-birds" })).data?.resourceBySlug as {
      translations: unknown[];
      analysis: unknown[];
      chunkTranslations: unknown[];
    };
    expect([shown.translations.length, shown.analysis.length, shown.chunkTranslations.length]).toEqual([2, 2, 2]);
  });

  it("without the local AI it finishes with what it has; Try again makes the rest", async () => {
    const { id, loc } = await create("quiet-birds");
    await complete((await claim("analysis.draft"))!, { sentences: [] });
    await complete((await claim("translations.translate"))!, { ai: false, items: [] });
    // Chunks were queued after the translation (nothing analysed: they finish with nothing).
    const chunks = await claim("translations.chunks");
    if (chunks) await complete(chunks, { ai: false, items: [] });
    expect((await state(id)).preparation).toMatchObject({ working: false, translated: 0, usedLanguageModel: false });

    expect(codeOf(await h.gql(AGAIN, { loc }, { token: h.people.viewerA.token }))).toBe("FORBIDDEN");
    expect((await h.gql(AGAIN, { loc }, owner())).data).toEqual({ prepareAgain: true });
    expect(codeOf(await h.gql(AGAIN, { loc }, owner()))).toBe("CONFLICT"); // already making it
    const again = (await claim("translations.translate"))!;
    expect(again.payload).toMatchObject({ locale: "vi" });
    await complete(again, { ai: true, items: [{ blockId: "para-1", start: 0, text: "Chim hót." }] });
    expect((await state(id)).preparation).toMatchObject({ translated: 1 });
  });
});
