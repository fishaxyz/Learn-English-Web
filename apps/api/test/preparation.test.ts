import { testDatabaseUrl } from "@english/database/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RichTextDocument } from "../src/modules/rich-text";
import { setAutomaticPreparation, setPreparationCooldown } from "../src/modules/translations/prepare";
import { codeOf, createHarness, type Harness } from "./helpers";

// A reading's translation and grammar are made automatically (ADR 0032), one step at a time (ADR 0033): opening the
// Publish step starts the Vietnamese translation; then come Analysis Mode, the chunk translations and the chunk links,
// each after a pause. Everything is approved as it comes, and publishing waits until it's all made. This test plays
// the worker.

const CREATE = `mutation($input: CreateResourceInput!) { createResource(input: $input) { id localizations { id } } }`;
const CLAIM = (type: string) => `mutation { claimJob(types: ["${type}"]) { id payload claimToken } }`;
const COMPLETE = `mutation($job: ID!, $token: String!, $result: JobPayload!) { completeJob(jobId: $job, claimToken: $token, result: $result) }`;
const STATE = `query($id: ID!) { editorialResource(id: $id) { localizations { draft { lockVersion
  preparation { locale working step startsAt voiceOverAt sentences translated analysed unsure chunkable chunked
    usedLanguageModel } } } } }`;
const START = `mutation($loc: ID!) { startPreparation(localizationId: $loc) }`;
const PUBLISH_NOW = `mutation($id: ID!, $v: Int!) { publishNow(localizationId: $id, lockVersion: $v) { id } }`;
const AGAIN = `mutation($loc: ID!) { prepareAgain(localizationId: $loc) }`;
const PUBLIC = `query($slug: String!) { resourceBySlug(kind: READING, slug: $slug) { ... on ReadingResource {
  translations { text } analysis { start } chunkTranslations { chunks { text } } } } }`;
const TYPES = ["translations.translate", "analysis.draft", "translations.chunks", "translations.chunklinks"];

const TEXT = "Birds sing. Lamps attract insects.";
const doc = (text: string): RichTextDocument => ({
  type: "doc",
  content: [{ type: "paragraph", attrs: { id: "para-1" }, content: [{ type: "text", text }] }],
});

type Job = { id: string; claimToken: string; payload: Record<string, unknown> };
type Preparation = {
  locale: string;
  working: boolean;
  step: string | null;
  startsAt: string | null;
  voiceOverAt: string | null;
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
    setPreparationCooldown(0);
  }, 60_000);
  afterAll(async () => {
    setAutomaticPreparation(false);
    setPreparationCooldown(180);
    await h?.drop();
  });

  const owner = () => ({ token: h.people.ownerA.token });
  const claim = async (type: string) => (await h.gql(CLAIM(type), {}, { worker: true })).data?.claimJob as Job | null;
  /** Only this step can be claimed now: the others wait their turn. */
  const only = async (type: string) => {
    for (const other of TYPES.filter((t) => t !== type)) expect(await claim(other), other).toBeNull();
    return (await claim(type))!;
  };
  const complete = (job: Job, result: unknown) =>
    h.gql(COMPLETE, { job: job.id, token: job.claimToken, result }, { worker: true });
  const start = async (loc: string) => (await h.gql(START, { loc }, owner())).data?.startPreparation as boolean;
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

  it("starts at the Publish step and makes one step at a time, all approved; publishing waits until then", async () => {
    const { id, loc } = await create("night-birds");
    // Saving the script starts nothing.
    for (const type of TYPES) expect(await claim(type)).toBeNull();
    expect((await state(id)).preparation).toMatchObject({ working: false, step: null, translated: 0 });

    // Opening the Publish step does: the translation first, and only it.
    expect(await start(loc)).toBe(true);
    expect(await start(loc)).toBe(false); // already under way
    expect((await state(id)).preparation).toEqual({
      locale: "vi",
      working: true,
      step: "TRANSLATE",
      startsAt: null,
      voiceOverAt: null,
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

    const translate = await only("translations.translate");
    expect(translate.payload).toMatchObject({ locale: "vi" });
    await complete(translate, {
      ai: true,
      items: [
        { blockId: "para-1", start: 0, text: "Chim hót." },
        { blockId: "para-1", start: 12, text: "Đèn thu hút côn trùng." },
      ],
    });
    expect((await state(id)).preparation).toMatchObject({ step: "ANALYSIS", translated: 2 });

    // Then Analysis Mode (spaCy).
    await complete(await only("analysis.draft"), {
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
    expect((await state(id)).preparation).toMatchObject({ step: "CHUNKS", analysed: 2, unsure: 1, chunkable: 2 });

    // Then the chunks, with the sentence translations to agree with.
    const chunks = await only("translations.chunks");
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

    // Then their links; after them, a last pause before the voice-over.
    const links = await only("translations.chunklinks");
    setPreparationCooldown(180);
    await complete(links, { ai: true, items: [] });
    const done = (await state(id)).preparation;
    expect(done).toMatchObject({
      working: false,
      step: null,
      startsAt: null,
      translated: 2,
      analysed: 2,
      chunkable: 2,
      chunked: 2,
      usedLanguageModel: true,
    });
    const pause = new Date(done.voiceOverAt!).getTime() - Date.now();
    expect(pause).toBeGreaterThan(170_000);
    expect(pause).toBeLessThanOrEqual(180_000);
    setPreparationCooldown(0);

    const now = (await state(id)).lockVersion;
    expect((await h.gql(PUBLISH_NOW, { id: loc, v: now }, owner())).errors).toBeUndefined();
    const shown = (await h.gql(PUBLIC, { slug: "night-birds" })).data?.resourceBySlug as {
      translations: unknown[];
      analysis: unknown[];
      chunkTranslations: unknown[];
    };
    expect([shown.translations.length, shown.analysis.length, shown.chunkTranslations.length]).toEqual([2, 2, 2]);
  });

  it("waits out the pause before the next step", async () => {
    const { id, loc } = await create("slow-birds");
    expect(await start(loc)).toBe(true);
    setPreparationCooldown(180);
    try {
      await complete((await claim("translations.translate"))!, { ai: true, items: [] });
    } finally {
      setPreparationCooldown(0);
    }
    const waiting = (await state(id)).preparation;
    expect(waiting).toMatchObject({ working: true, step: "ANALYSIS" });
    expect(new Date(waiting.startsAt!).getTime()).toBeGreaterThan(Date.now() + 170_000);
    for (const type of TYPES) expect(await claim(type)).toBeNull(); // not yet
    const v = (await state(id)).lockVersion;
    expect(codeOf(await h.gql(PUBLISH_NOW, { id: loc, v }, owner()))).toBe("CONFLICT");
  });

  it("without the local AI it finishes with what it has; Try again makes the rest", async () => {
    const { id, loc } = await create("quiet-birds");
    expect(await start(loc)).toBe(true);
    await complete((await claim("translations.translate"))!, { ai: false, items: [] });
    await complete((await claim("analysis.draft"))!, { sentences: [] });
    for (const type of TYPES) expect(await claim(type)).toBeNull(); // nothing analysed: no chunks
    expect((await state(id)).preparation).toMatchObject({ working: false, translated: 0, usedLanguageModel: false });
    // Opening the Publish step again doesn't redo it: Try again does.
    expect(await start(loc)).toBe(false);

    expect(codeOf(await h.gql(AGAIN, { loc }, { token: h.people.viewerA.token }))).toBe("FORBIDDEN");
    expect((await h.gql(AGAIN, { loc }, owner())).data).toEqual({ prepareAgain: true });
    expect(codeOf(await h.gql(AGAIN, { loc }, owner()))).toBe("CONFLICT"); // already making it
    const again = await only("translations.translate");
    expect(again.payload).toMatchObject({ locale: "vi" });
    await complete(again, { ai: true, items: [{ blockId: "para-1", start: 0, text: "Chim hót." }] });
    expect((await state(id)).preparation).toMatchObject({ translated: 1, step: "ANALYSIS" });
  });
});
