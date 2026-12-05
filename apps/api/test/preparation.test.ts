import { testDatabaseUrl } from "@english/database/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RichTextDocument } from "../src/modules/rich-text";
import { setAutomaticPreparation, setChunkMethod, setPreparationCooldown } from "../src/modules/translations/prepare";
import { codeOf, createHarness, type Harness } from "./helpers";

// A reading's translation and grammar are made automatically (ADR 0032) from the Script step (ADR 0034), one step at
// a time with a pause after each (ADR 0033). "Apply" starts it (ADR 0035): the sentence translations into each chosen
// language, then Analysis Mode, then each language's chunk translations and chunk links. Everything is approved as it
// comes, and publishing waits until it's all made. This test plays the worker.

const CREATE = `mutation($input: CreateResourceInput!) { createResource(input: $input) { id localizations { id } } }`;
const UPDATE = `mutation($input: UpdateDraftInput!) { updateDraft(input: $input) { id } }`;
const CLAIM = (type: string) => `mutation { claimJob(types: ["${type}"]) { id payload claimToken } }`;
const COMPLETE = `mutation($job: ID!, $token: String!, $result: JobPayload!) { completeJob(jobId: $job, claimToken: $token, result: $result) }`;
const STATE = `query($id: ID!) { editorialResource(id: $id) { localizations { draft { lockVersion translationLocales
  preparation { locales started working step stepLocale startsAt voiceOverAt sentences analysed unsure
    languages { locale translated chunkable chunked usedLanguageModel } } } } } }`;
const PUBLISH_NOW = `mutation($id: ID!, $v: Int!) { publishNow(localizationId: $id, lockVersion: $v) { id } }`;
const AGAIN = `mutation($loc: ID!) { prepareAgain(localizationId: $loc) }`;
const APPLY = `mutation($loc: ID!, $locales: [String!]!) { applyTranslation(localizationId: $loc, locales: $locales) }`;
const PUBLIC = `query($slug: String!) { resourceBySlug(kind: READING, slug: $slug) { ... on ReadingResource {
  translations { locale text } analysis { start } chunkTranslations { locale } } } }`;
const TYPES = [
  "translations.translate",
  "analysis.draft",
  "translations.chunks",
  "translations.chunklinks",
  "translations.align",
];

const TEXT = "Birds sing. Lamps attract insects.";
const doc = (text: string): RichTextDocument => ({
  type: "doc",
  content: [{ type: "paragraph", attrs: { id: "para-1" }, content: [{ type: "text", text }] }],
});
const ANALYSIS = {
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
};
const translated = (locale: string) => ({
  ai: true,
  items: [
    { blockId: "para-1", start: 0, text: `[${locale}] Birds sing.` },
    { blockId: "para-1", start: 12, text: `[${locale}] Lamps attract insects.` },
  ],
});
const chunked = (locale: string) => ({
  ai: true,
  items: [
    { blockId: "para-1", start: 0, texts: [`${locale} birds`, `${locale} sing`] },
    { blockId: "para-1", start: 12, texts: [`${locale} lamps`, `${locale} attract`, `${locale} insects`] },
  ],
});

type Job = { id: string; claimToken: string; payload: Record<string, unknown> };
type Language = {
  locale: string;
  translated: number;
  chunkable: number;
  chunked: number;
  usedLanguageModel: boolean | null;
};
type Preparation = {
  locales: string[];
  started: boolean;
  working: boolean;
  step: string | null;
  stepLocale: string | null;
  startsAt: string | null;
  voiceOverAt: string | null;
  sentences: number;
  analysed: number;
  unsure: number;
  languages: Language[];
};

describe.skipIf(!testDatabaseUrl)("automatic translation and grammar", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
    setAutomaticPreparation(true);
    setPreparationCooldown(0);
    // These tests use the language model for the chunks (CHUNK_TRANSLATION=qwen); the aligner is tested below.
    setChunkMethod("qwen");
  }, 60_000);
  afterAll(async () => {
    setAutomaticPreparation(false);
    setPreparationCooldown(180);
    setChunkMethod("aligner");
    await h?.drop();
  });

  const owner = () => ({ token: h.people.ownerA.token });
  const claim = async (type: string) => (await h.gql(CLAIM(type), {}, { worker: true })).data?.claimJob as Job | null;
  /** Only this step can be claimed now: the others wait their turn. */
  const only = async (type: string, locale?: string) => {
    for (const other of TYPES.filter((t) => t !== type)) expect(await claim(other), other).toBeNull();
    const job = (await claim(type))!;
    expect(job, type).toBeTruthy();
    if (locale) expect(job.payload.locale).toBe(locale);
    return job;
  };
  const anyJob = async () => {
    for (const type of TYPES) {
      const job = await claim(type);
      if (job) return job;
    }
    return null;
  };
  const nothing = async () => {
    for (const type of TYPES) expect(await claim(type), type).toBeNull();
  };
  const complete = async (job: Job, result: unknown) => {
    const r = await h.gql(COMPLETE, { job: job.id, token: job.claimToken, result }, { worker: true });
    expect(r.errors).toBeUndefined();
  };
  const input = (slug: string, extra: Record<string, unknown> = {}) => ({
    input: { siteId: h.a.siteId, kind: "READING", slug, title: "Night birds", body: doc(TEXT), ...extra },
  });
  const apply = async (loc: string, locales: string[]) => {
    const r = await h.gql(APPLY, { loc, locales }, owner());
    expect(r.errors).toBeUndefined();
  };
  const create = async (slug: string) => {
    const created = await h.gql(CREATE, input(slug), owner());
    expect(created.errors).toBeUndefined();
    const r = created.data?.createResource as { id: string; localizations: { id: string }[] };
    return { id: r.id, loc: r.localizations[0]!.id };
  };
  const state = async (id: string) => {
    const r = await h.gql(STATE, { id }, owner());
    expect(r.errors).toBeUndefined();
    return (
      r.data?.editorialResource as {
        localizations: {
          draft: { lockVersion: number; translationLocales: string[]; preparation: Preparation };
        }[];
      }
    ).localizations[0]!.draft;
  };
  const update = async (id: string, loc: string, fields: Record<string, unknown>) => {
    const v = (await state(id)).lockVersion;
    const r = await h.gql(UPDATE, { input: { localizationId: loc, lockVersion: v, ...fields } }, owner());
    expect(r.errors).toBeUndefined();
  };

  it("Apply makes each chosen language's translation, then the analysis, then their chunks", async () => {
    const { id, loc } = await create("night-birds");
    // Saving the script starts nothing.
    await update(id, loc, { body: doc(TEXT) });
    await nothing();
    expect((await state(id)).preparation).toMatchObject({ started: false, working: false });

    await apply(loc, ["fr", "vi"]);
    const first = await state(id);
    expect(first.translationLocales).toEqual(["vi", "fr"]); // in the usual order
    expect(first.preparation).toMatchObject({
      locales: ["vi", "fr"],
      started: true,
      working: true,
      step: "TRANSLATE",
      stepLocale: "vi",
      startsAt: null,
      sentences: 2,
    });
    expect(codeOf(await h.gql(PUBLISH_NOW, { id: loc, v: first.lockVersion }, owner()))).toBe("CONFLICT");

    // Each language's sentence translation first, one at a time.
    await complete(await only("translations.translate", "vi"), translated("vi"));
    await complete(await only("translations.translate", "fr"), translated("fr"));
    expect((await state(id)).preparation).toMatchObject({ step: "ANALYSIS", stepLocale: null });

    // Then Analysis Mode (spaCy), alone.
    await complete(await only("analysis.draft"), ANALYSIS);
    expect((await state(id)).preparation).toMatchObject({ step: "CHUNKS", stepLocale: "vi", analysed: 2, unsure: 1 });

    // Then each language's chunks (agreeing with its sentence translations) and their links.
    const chunks = await only("translations.chunks", "vi");
    expect((chunks.payload.sentences as { translation: string | null }[]).map((s) => s.translation)).toEqual([
      "[vi] Birds sing.",
      "[vi] Lamps attract insects.",
    ]);
    await complete(chunks, chunked("vi"));
    await complete(await only("translations.chunklinks", "vi"), { ai: true, items: [] });
    await complete(await only("translations.chunks", "fr"), chunked("fr"));
    const links = await only("translations.chunklinks", "fr");
    // After the last one, a pause before the voice-over.
    setPreparationCooldown(180);
    await complete(links, { ai: true, items: [] });
    await nothing();
    const done = (await state(id)).preparation;
    expect(done).toMatchObject({ working: false, step: null, startsAt: null, analysed: 2 });
    expect(done.languages).toEqual([
      { locale: "vi", translated: 2, chunkable: 2, chunked: 2, usedLanguageModel: true },
      { locale: "fr", translated: 2, chunkable: 2, chunked: 2, usedLanguageModel: true },
    ]);
    const pause = new Date(done.voiceOverAt!).getTime() - Date.now();
    expect(pause).toBeGreaterThan(170_000);
    expect(pause).toBeLessThanOrEqual(181_000);
    setPreparationCooldown(0);

    const now = (await state(id)).lockVersion;
    expect((await h.gql(PUBLISH_NOW, { id: loc, v: now }, owner())).errors).toBeUndefined();
    const shown = (await h.gql(PUBLIC, { slug: "night-birds" })).data?.resourceBySlug as {
      translations: { locale: string }[];
      analysis: unknown[];
      chunkTranslations: unknown[];
    };
    expect(shown.translations.map((t) => t.locale).sort()).toEqual(["fr", "fr", "vi", "vi"]);
    expect(shown.analysis).toHaveLength(2);
    expect(shown.chunkTranslations).toHaveLength(4);
  });

  it("Vietnamese unless chosen otherwise; only known languages; editors only", async () => {
    const { id, loc } = await create("plain-birds");
    expect((await state(id)).translationLocales).toEqual(["vi"]);
    expect(codeOf(await h.gql(APPLY, { loc, locales: ["es"] }, owner()))).toBe("VALIDATION_ERROR");
    expect(codeOf(await h.gql(APPLY, { loc, locales: ["vi"] }, { token: h.people.viewerA.token }))).toBe("FORBIDDEN");
    await apply(loc, ["vi"]);
    await complete(await only("translations.translate", "vi"), translated("vi"));
    await complete(await only("analysis.draft"), ANALYSIS);
    await complete(await only("translations.chunks", "vi"), chunked("vi"));
    await complete(await only("translations.chunklinks", "vi"), { ai: true, items: [] });
    await nothing();
  });

  it("waits out the pause before the next step; a new script drops the waiting step", async () => {
    const { id, loc } = await create("slow-birds");
    await apply(loc, ["vi"]);
    setPreparationCooldown(180);
    try {
      await complete((await claim("translations.translate"))!, translated("vi"));
    } finally {
      setPreparationCooldown(0);
    }
    const waiting = (await state(id)).preparation;
    expect(waiting).toMatchObject({ working: true, step: "ANALYSIS" });
    expect(new Date(waiting.startsAt!).getTime()).toBeGreaterThan(Date.now() + 170_000);
    await nothing(); // not yet
    const v = (await state(id)).lockVersion;
    expect(codeOf(await h.gql(PUBLISH_NOW, { id: loc, v }, owner()))).toBe("CONFLICT");

    // Saving the script while it's under way drops the waiting step (made for the old script) and starts again.
    await update(id, loc, { body: doc(`${TEXT} Owls hoot.`) });
    expect((await state(id)).preparation).toMatchObject({ step: "TRANSLATE", startsAt: null });
    const again = await only("translations.translate", "vi");
    const sentences = (again.payload.paragraphs as { sentences: { text: string }[] }[])[0]!.sentences;
    expect(sentences.map((s) => s.text)).toContain("Owls hoot.");
  });

  it("a script saved while a step runs starts the work again after it; Apply with a new language makes it", async () => {
    const { id, loc } = await create("busy-birds");
    await apply(loc, ["vi"]);
    const running = (await claim("translations.translate"))!;
    await update(id, loc, { body: doc(`${TEXT} Owls hoot.`) });
    await complete(running, translated("vi"));
    // The new sentence is translated first, then the work carries on.
    await complete(await only("translations.translate", "vi"), {
      ai: true,
      items: [{ blockId: "para-1", start: 35, text: "[vi] Owls hoot." }],
    });
    await complete(await only("analysis.draft"), {
      sentences: [
        ...ANALYSIS.sentences,
        {
          blockId: "para-1",
          start: 35,
          parts: [
            { role: "S", start: 35, end: 39 },
            { role: "V", start: 40, end: 44 },
          ],
          clauses: [],
          unsure: false,
        },
      ],
    });
    for (let job = await anyJob(); job; job = await anyJob()) await complete(job, { ai: true, items: [] });

    // Apply again with German: only German is made.
    await apply(loc, ["vi", "de"]);
    await complete(await only("translations.translate", "de"), {
      ai: true,
      items: [...translated("de").items, { blockId: "para-1", start: 35, text: "[de] Owls hoot." }],
    });
    expect((await state(id)).preparation.languages.map((l) => [l.locale, l.translated])).toEqual([
      ["vi", 3],
      ["de", 3],
    ]);
    for (let job = await anyJob(); job; job = await anyJob()) {
      await complete(job, job.payload.sentences && !job.payload.locale ? { sentences: [] } : { ai: true, items: [] });
    }
  });

  it("without the local AI it finishes with what it has; Try again makes the rest", async () => {
    const { id, loc } = await create("quiet-birds");
    await apply(loc, ["vi"]);
    await complete((await claim("translations.translate"))!, { ai: false, items: [] });
    await complete((await claim("analysis.draft"))!, ANALYSIS);
    await complete((await claim("translations.chunks"))!, { ai: false, items: [] });
    await nothing(); // no translations: nothing to link
    const quiet = (await state(id)).preparation;
    expect(quiet).toMatchObject({ working: false, started: true });
    expect(quiet.languages[0]).toMatchObject({ translated: 0, usedLanguageModel: false });

    expect(codeOf(await h.gql(AGAIN, { loc }, { token: h.people.viewerA.token }))).toBe("FORBIDDEN");
    expect((await h.gql(AGAIN, { loc }, owner())).data).toEqual({ prepareAgain: true });
    expect(codeOf(await h.gql(AGAIN, { loc }, owner()))).toBe("CONFLICT"); // already making it
    const again = await only("translations.translate", "vi");
    await complete(again, { ai: true, items: [{ blockId: "para-1", start: 0, text: "Chim hót." }] });
    const after = (await state(id)).preparation;
    expect(after).toMatchObject({ step: "CHUNKS" });
    expect(after.languages[0]).toMatchObject({ translated: 1 });
  });
});

// Chunk alignment (ADR 0037): with CHUNK_TRANSLATION=aligner (the default), each language's chunks are one step: the
// worker's chunk aligner finds each chunk's piece of the sentence translation, its translation and its link at once.
describe.skipIf(!testDatabaseUrl)("chunk alignment", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
    setAutomaticPreparation(true);
    setPreparationCooldown(0);
    setChunkMethod("aligner");
  }, 60_000);
  afterAll(async () => {
    setAutomaticPreparation(false);
    setPreparationCooldown(180);
    await h?.drop();
  });

  const owner = () => ({ token: h.people.ownerA.token });
  const claim = async (type: string) => (await h.gql(CLAIM(type), {}, { worker: true })).data?.claimJob as Job | null;
  const only = async (type: string, locale?: string) => {
    for (const other of TYPES.filter((t) => t !== type)) expect(await claim(other), other).toBeNull();
    const job = (await claim(type))!;
    expect(job, type).toBeTruthy();
    if (locale) expect(job.payload.locale).toBe(locale);
    return job;
  };
  const complete = async (job: Job, result: unknown) => {
    const r = await h.gql(COMPLETE, { job: job.id, token: job.claimToken, result }, { worker: true });
    expect(r.errors).toBeUndefined();
  };
  const CHUNKS = `query($id: ID!) { editorialResource(id: $id) { localizations { draft {
    chunkTranslations(locale: "vi") { sentences { autoApproved chunks { source text unsure } } }
    translations(locale: "vi") { sentences { translation { chunkLinks { start end targetStart targetEnd } } } }
    preparation { step languages { locale chunked unsure } } } } } }`;

  it("aligns each chunk after the translation and Analysis Mode: its piece, its link, and worth a look", async () => {
    const created = await h.gql(
      CREATE,
      { input: { siteId: h.a.siteId, kind: "READING", slug: "aligned-birds", title: "Birds", body: doc(TEXT) } },
      owner()
    );
    const r = created.data?.createResource as { id: string; localizations: { id: string }[] };
    const [id, loc] = [r.id, r.localizations[0]!.id];
    expect((await h.gql(APPLY, { loc, locales: ["vi"] }, owner())).errors).toBeUndefined();
    await complete(await only("translations.translate", "vi"), {
      ai: true,
      items: [
        { blockId: "para-1", start: 0, text: "Chim hót." },
        { blockId: "para-1", start: 12, text: "Đèn thu hút côn trùng." },
      ],
    });
    await complete(await only("analysis.draft"), ANALYSIS);

    // One step for the chunks: no language-model chunks or links.
    const align = await only("translations.align", "vi");
    expect(align.payload.sentences).toEqual([
      {
        blockId: "para-1",
        start: 0,
        source: "Birds sing.",
        translation: "Chim hót.",
        chunks: [
          { start: 0, end: 5 },
          { start: 6, end: 10 },
        ],
      },
      {
        blockId: "para-1",
        start: 12,
        source: "Lamps attract insects.",
        translation: "Đèn thu hút côn trùng.",
        chunks: [
          { start: 0, end: 5 },
          { start: 6, end: 13 },
          { start: 14, end: 21 },
        ],
      },
    ]);
    await complete(align, {
      items: [
        {
          blockId: "para-1",
          start: 0,
          texts: ["Chim", "hót"],
          targets: [
            [0, 4],
            [5, 8],
          ],
          unsure: [false, false],
        },
        {
          blockId: "para-1",
          start: 12,
          texts: ["Đèn", "thu hút", ""],
          targets: [[0, 3], [4, 11], null],
          unsure: [false, false, true],
        },
      ],
    });
    for (const type of TYPES) expect(await claim(type), type).toBeNull();

    const draft = (
      (await h.gql(CHUNKS, { id }, owner())).data?.editorialResource as {
        localizations: { draft: Record<string, any> }[];
      }
    ).localizations[0]!.draft;
    expect(draft.chunkTranslations.sentences.map((s: any) => s.chunks)).toEqual([
      [
        { source: "Birds", text: "Chim", unsure: false },
        { source: "sing", text: "hót", unsure: false },
      ],
      [
        { source: "Lamps", text: "Đèn", unsure: false },
        { source: "attract", text: "thu hút", unsure: false },
        { source: "insects", text: "", unsure: true },
      ],
    ]);
    expect(draft.chunkTranslations.sentences.every((s: any) => s.autoApproved)).toBe(true);
    // The pieces are the links too (the empty one has none).
    expect(draft.translations.sentences[1].translation.chunkLinks).toEqual([
      { start: 0, end: 5, targetStart: 0, targetEnd: 3 },
      { start: 6, end: 13, targetStart: 4, targetEnd: 11 },
    ]);
    expect(draft.preparation).toMatchObject({ step: null, languages: [{ locale: "vi", chunked: 2, unsure: 1 }] });
  });

  it("drops pieces found for a translation that changed meanwhile", async () => {
    const created = await h.gql(
      CREATE,
      { input: { siteId: h.a.siteId, kind: "READING", slug: "stale-birds", title: "Birds", body: doc(TEXT) } },
      owner()
    );
    const r = created.data?.createResource as { id: string; localizations: { id: string }[] };
    const loc = r.localizations[0]!.id;
    await h.gql(APPLY, { loc, locales: ["vi"] }, owner());
    await complete((await claim("translations.translate"))!, {
      ai: true,
      items: [
        { blockId: "para-1", start: 0, text: "Chim hót." },
        { blockId: "para-1", start: 12, text: "Đèn thu hút côn trùng." },
      ],
    });
    await complete((await claim("analysis.draft"))!, ANALYSIS);
    const align = (await claim("translations.align"))!;
    // Wrong lengths and a translation it wasn't given: nothing is kept.
    await complete(align, {
      items: [
        { blockId: "para-1", start: 0, texts: ["Chim"], targets: [[0, 4]], unsure: [false] },
        { blockId: "para-1", start: 99, texts: ["x"], targets: [null], unsure: [true] },
      ],
    });
    const draft = (
      (await h.gql(CHUNKS, { id: r.id }, owner())).data?.editorialResource as {
        localizations: { draft: Record<string, any> }[];
      }
    ).localizations[0]!.draft;
    expect(draft.preparation.languages[0]).toMatchObject({ chunked: 0, unsure: 0 });
  });
});
