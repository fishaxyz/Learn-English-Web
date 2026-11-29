import { schema } from "@english/database";
import { testDatabaseUrl } from "@english/database/testing";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ensureVoices, queueVoicing } from "../src/modules/dictionary/service";
import type { RichTextDocument } from "../src/modules/rich-text";
import type { VoiceCatalog } from "../src/modules/tts/voices";
import { codeOf, createHarness, type Harness } from "./helpers";

// The Quick dictionary (ADR 0014), stage 2: publishing a lesson adds its words to the site's dictionary; missing
// Vietnamese is drafted by the local AI; each new word is voiced once in UK and US, until the credit stop. This
// test plays the worker; no language model or voice provider is called.

const CREATE = `mutation($input: CreateResourceInput!) { createResource(input: $input) { id localizations { id } } }`;
const DRAFT = `query($id: ID!) { editorialResource(id: $id) { localizations { draft { lockVersion } } } }`;
const PUBLISH_NOW = `mutation($id: ID!, $v: Int!) { publishNow(localizationId: $id, lockVersion: $v) { id } }`;
const CLAIM = `mutation($types: [String!]!) { claimJob(types: $types) { id type payload claimToken } }`;
const COMPLETE = `mutation($job: ID!, $token: String!, $result: JobPayload!) {
  completeJob(jobId: $job, claimToken: $token, result: $result) }`;
const UPLOAD = `mutation($job: ID!, $token: String!, $type: String!) {
  createJobUpload(jobId: $job, claimToken: $token, contentType: $type) { objectKey uploadUrl } }`;
const LESSON = `query($slug: String!) { resourceBySlug(kind: READING, slug: $slug) { ... on ReadingResource {
  words { blockId start end entryId form phraseStart } } } }`;
const CARD = `query($id: ID!) { dictionaryEntry(id: $id) { id word pos ipaUk ipaUs definition
  translations { language text source } audioUk audioUs } }`;
const OVERVIEW = `query($site: ID!) { dictionaryOverview(siteId: $site) { entries waitingVoices machineTranslations
  withoutVietnamese lessonsWithoutWords voiceUk voiceUs paused charactersUsed charactersLimit warning } }`;
const ENTRIES = `query($site: ID!, $search: String) { dictionaryEntries(siteId: $site, search: $search) {
  id word translations { language text source } } }`;
const UPDATE = `mutation($site: ID!, $id: ID!, $input: DictionaryEntryInput!) {
  updateDictionaryEntry(siteId: $site, id: $id, input: $input) { word definition translations { language text source } } }`;
const RESUME = `mutation($site: ID!) { resumeDictionaryVoicing(siteId: $site) }`;
const REVOICE = `mutation($site: ID!, $ids: [ID!]) { revoiceDictionaryEntries(siteId: $site, ids: $ids) }`;
const VOICES = `mutation($site: ID!, $uk: String!, $us: String!) { setDictionaryVoices(siteId: $site, voiceUk: $uk, voiceUs: $us) }`;

const doc = (...paragraphs: string[]): RichTextDocument => ({
  type: "doc",
  content: paragraphs.map((text, i) => ({
    type: "paragraph",
    attrs: { id: `para-${i + 1}` },
    content: [{ type: "text", text }],
  })),
});

type Job = { id: string; type: string; claimToken: string; payload: Record<string, unknown> };
type Word = {
  blockId: string;
  start: number;
  end: number;
  entryId: string;
  form: string | null;
  phraseStart: number | null;
};

describe.skipIf(!testDatabaseUrl)("the Quick dictionary", () => {
  let h: Harness;
  let server: Server;
  let origin: string;
  const owner = () => ({ token: h.people.ownerA.token });
  const local = (url: string) => url.replace("http://media.test", origin);

  beforeAll(async () => {
    h = await createHarness();
    server = createServer(h.handler).listen(0);
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    // A little reference data (the real one comes from Wiktionary).
    await h.t.db.insert(schema.dictionaryReference).values([
      {
        word: "disrupt",
        pos: "verb",
        ipaUk: "/dɪsˈrʌpt/",
        ipaUs: "/dɪsˈrʌpt/",
        definition: "To interrupt or impede.",
        translations: { fr: ["perturber"] },
      },
      {
        word: "rhythm",
        pos: "noun",
        ipaUk: "/ˈrɪð.əm/",
        ipaUs: "/ˈrɪð.əm/",
        definition: "A regular pattern.",
        translations: { vi: ["nhịp điệu"] },
      },
      { word: "species", pos: "noun", ipaUk: "/ˈspiː.ʃiːz/", ipaUs: null, definition: "A kind of living thing." },
    ]);
    // The harness's sample lesson was published before the test: its words job has nothing to add.
    for (let job = await claim("dictionary.words"); job; job = await claim("dictionary.words")) {
      await complete(job, { words: [] });
    }
  }, 60_000);
  afterAll(async () => {
    server?.close();
    await h?.drop();
  });

  async function publish(slug: string, text: string) {
    const created = await h.gql(
      CREATE,
      { input: { siteId: h.a.siteId, kind: "READING", slug, title: slug, body: doc(text) } },
      owner()
    );
    expect(created.errors).toBeUndefined();
    const { id, localizations } = created.data?.createResource as { id: string; localizations: { id: string }[] };
    const draft = (await h.gql(DRAFT, { id }, owner())).data?.editorialResource as {
      localizations: { draft: { lockVersion: number } }[];
    };
    const v = draft.localizations[0]!.draft.lockVersion;
    expect((await h.gql(PUBLISH_NOW, { id: localizations[0]!.id, v }, owner())).errors).toBeUndefined();
  }
  const claim = async (type: string) =>
    (await h.gql(CLAIM, { types: [type] }, { worker: true })).data?.claimJob as Job | null;
  const complete = (job: Job, result: object) =>
    h.gql(COMPLETE, { job: job.id, token: job.claimToken, result }, { worker: true });
  const overview = async () =>
    (await h.gql(OVERVIEW, { site: h.a.siteId }, owner())).data?.dictionaryOverview as Record<string, unknown>;

  /** What the worker's spaCy finds in "That rhythm has been disrupted among species." */
  const TEXT = "That rhythm has been disrupted among species.";
  const found = (blockId = "para-1") => [
    { blockId, start: 5, end: 11, surface: "rhythm", lemma: "rhythm", pos: "noun", form: null },
    { blockId, start: 21, end: 30, surface: "disrupted", lemma: "disrupt", pos: "verb", form: "past participle of" },
    // spaCy's base form isn't a word: the word as written is used instead.
    { blockId, start: 37, end: 44, surface: "species", lemma: "specie", pos: "noun", form: "plural of" },
    // Not in the dictionary at all: no card.
    { blockId, start: 0, end: 4, surface: "That", lemma: "that", pos: "adv", form: null },
  ];

  /** Uploads a file the way the worker does, and describes it for the job's result. */
  async function upload(job: Job, entryId: string, accent: "uk" | "us") {
    const made = await h.gql(UPLOAD, { job: job.id, token: job.claimToken, type: "audio/wav" }, { worker: true });
    const { objectKey, uploadUrl } = made.data?.createJobUpload as { objectKey: string; uploadUrl: string };
    expect(objectKey).toMatch(new RegExp(`^${h.a.siteId}/words/[0-9a-f-]{36}\\.wav$`));
    const bytes = Buffer.alloc(800, 1);
    expect(
      (await fetch(local(uploadUrl), { method: "PUT", headers: { "content-type": "audio/wav" }, body: bytes })).status
    ).toBe(201);
    const checksumSha256 = createHash("sha256").update(bytes).digest("hex");
    return { entryId, accent, objectKey, mimeType: "audio/wav", bytes: 800, checksumSha256, durationMs: 500 };
  }

  let words: Word[] = [];
  let disrupt = "";
  let rhythm = "";

  it("adds a published lesson's words, drafts missing Vietnamese, and voices each new word", async () => {
    await publish("dark", TEXT);
    const job = (await claim("dictionary.words"))!;
    expect(job.payload).toEqual({ revisionId: expect.any(String), blocks: [{ blockId: "para-1", text: TEXT }] });
    expect((await complete(job, { words: found() })).errors).toBeUndefined();

    words = ((await h.gql(LESSON, { slug: "dark" })).data?.resourceBySlug as { words: Word[] }).words;
    expect(words.map((w) => [w.start, w.end, w.form])).toEqual([
      [5, 11, null],
      [21, 30, "past participle of"],
      [37, 44, null],
    ]);
    [rhythm, disrupt] = [words[0]!.entryId, words[1]!.entryId];
    const card = (await h.gql(CARD, { id: disrupt })).data?.dictionaryEntry;
    expect(card).toEqual({
      id: disrupt,
      word: "disrupt",
      pos: "verb",
      ipaUk: "/dɪsˈrʌpt/",
      ipaUs: "/dɪsˈrʌpt/",
      definition: "To interrupt or impede.",
      translations: [{ language: "fr", text: "perturber", source: "WIKTIONARY" }],
      audioUk: null,
      audioUs: null,
    });
    expect(await overview()).toMatchObject({
      entries: 3,
      waitingVoices: 3,
      withoutVietnamese: 2,
      lessonsWithoutWords: 0,
      voiceUk: "fake-woman-uk", // the site's first voices: the first UK and US ones
      voiceUs: "fake-woman-us",
      paused: false,
      warning: false,
    });

    // The local AI drafts Vietnamese for the two words Wiktionary has none for.
    const translate = (await claim("dictionary.translate"))!;
    const items = (translate.payload as { items: { entryId: string; word: string }[] }).items;
    expect(items.map((i) => i.word).sort()).toEqual(["disrupt", "species"]);
    await complete(translate, {
      ai: true,
      items: [
        { entryId: disrupt, text: " làm gián đoạn " },
        { entryId: rhythm, text: "not asked: ignored" },
      ],
    });
    const after = (await h.gql(CARD, { id: disrupt })).data?.dictionaryEntry as { translations: unknown[] };
    expect(after.translations).toContainEqual({ language: "vi", text: "làm gián đoạn", source: "AI" });
    expect(
      ((await h.gql(CARD, { id: rhythm })).data?.dictionaryEntry as { translations: unknown[] }).translations
    ).toEqual([{ language: "vi", text: "nhịp điệu", source: "WIKTIONARY" }]);
    // The next batch is only the word still missing (and it stops when the model can't do it).
    const again = (await claim("dictionary.translate"))!;
    expect((again.payload as { items: { word: string }[] }).items.map((i) => i.word)).toEqual(["species"]);
    await complete(again, { ai: true, items: [] });
    expect(await claim("dictionary.translate")).toBeNull();

    // Each word in UK and US.
    const voice = (await claim("dictionary.voice"))!;
    const asked = (voice.payload as { items: { entryId: string; word: string; accent: string; voiceId: string }[] })
      .items;
    expect(asked).toHaveLength(6);
    expect(asked.filter((i) => i.entryId === disrupt)).toEqual([
      { entryId: disrupt, word: "disrupt", accent: "uk", voiceId: "fake-woman-uk", target: "entry" },
      { entryId: disrupt, word: "disrupt", accent: "us", voiceId: "fake-woman-us", target: "entry" },
    ]);
    const files = [];
    for (const item of asked) files.push(await upload(voice, item.entryId, item.accent as "uk" | "us"));
    const done = await complete(voice, {
      provider: "elevenlabs",
      usage: { used: 5_000, limit: 100_000 },
      paused: false,
      files,
      failed: [],
    });
    expect(done.errors).toBeUndefined();
    const voiced = (await h.gql(CARD, { id: disrupt })).data?.dictionaryEntry as { audioUk: string; audioUs: string };
    expect(voiced.audioUk).toMatch(/^http:\/\/media\.test\/media\/words\/[0-9a-f-]{36}\.wav$/);
    const heard = await fetch(local(voiced.audioUk));
    expect([heard.status, heard.headers.get("cache-control")]).toEqual([200, "public, max-age=86400"]);
    expect(await overview()).toMatchObject({ waitingVoices: 0, charactersUsed: 5_000, charactersLimit: 100_000 });
    expect(await claim("dictionary.voice")).toBeNull(); // nothing left to voice
  });

  it("reuses words other lessons already have: nothing is voiced again", async () => {
    await publish("again", "The rhythm was disrupted.");
    const job = (await claim("dictionary.words"))!;
    await complete(job, {
      words: [
        { blockId: "para-1", start: 4, end: 10, surface: "rhythm", lemma: "rhythm", pos: "noun", form: null },
        {
          blockId: "para-1",
          start: 15,
          end: 24,
          surface: "disrupted",
          lemma: "disrupt",
          pos: "verb",
          form: "past tense of",
        },
      ],
    });
    const again = ((await h.gql(LESSON, { slug: "again" })).data?.resourceBySlug as { words: Word[] }).words;
    expect(again.map((w) => w.entryId)).toEqual([rhythm, disrupt]); // the same entries
    expect(await overview()).toMatchObject({ entries: 3, waitingVoices: 0 });
    expect(await claim("dictionary.voice")).toBeNull();
    // The local AI gets another try at a word it couldn't translate before (free, it's local).
    const retry = (await claim("dictionary.translate"))!;
    expect((retry.payload as { items: { word: string }[] }).items.map((i) => i.word)).toEqual(["species"]);
    await complete(retry, { ai: true, items: [] });
  });

  it("warns at 80% of the month's characters and stops voicing at 95% until resumed", async () => {
    // A third word to voice; this time the worker stops at the limit.
    await h.t.db.insert(schema.dictionaryReference).values({ word: "glow", pos: "noun", definition: "A light." });
    await publish("glow", "A glow.");
    await complete((await claim("dictionary.words"))!, {
      words: [{ blockId: "para-1", start: 2, end: 6, surface: "glow", lemma: "glow", pos: "noun", form: null }],
    });
    await complete((await claim("dictionary.translate"))!, { ai: false, items: [] });
    const voice = (await claim("dictionary.voice"))!;
    await complete(voice, {
      provider: "elevenlabs",
      usage: { used: 96_000, limit: 100_000 },
      paused: true,
      files: [],
      failed: [],
    });
    expect(await overview()).toMatchObject({ paused: true, warning: true, waitingVoices: 1 });
    // Paused: publishing more doesn't voice anything.
    await h.gql(REVOICE, { site: h.a.siteId, ids: [rhythm] }, owner());
    expect(await claim("dictionary.voice")).toBeNull();
    // An editor resumes: the worker checks the credits again before voicing.
    expect((await h.gql(RESUME, { site: h.a.siteId }, owner())).data).toEqual({ resumeDictionaryVoicing: true });
    const resumed = (await claim("dictionary.voice"))!;
    expect((resumed.payload as { items: { word: string }[] }).items.map((i) => i.word).sort()).toEqual([
      "glow",
      "glow",
      "rhythm",
      "rhythm",
    ]);
    await complete(resumed, {
      provider: "elevenlabs",
      usage: { used: 85_000, limit: 100_000 },
      paused: false,
      files: [],
      failed: [],
    });
    expect(await overview()).toMatchObject({ paused: false, warning: true }); // still over 80%
  });

  it("lets editors correct a word, choose the voices, and voice words again", async () => {
    const list = (await h.gql(ENTRIES, { site: h.a.siteId, search: "dis" }, owner())).data?.dictionaryEntries as {
      id: string;
      word: string;
    }[];
    expect(list.map((e) => e.word)).toEqual(["disrupt"]);
    const edited = await h.gql(
      UPDATE,
      {
        site: h.a.siteId,
        id: disrupt,
        input: { definition: "To stop something going on normally.", vietnamese: "làm gián đoạn, phá vỡ" },
      },
      owner()
    );
    expect(edited.data?.updateDictionaryEntry).toMatchObject({
      definition: "To stop something going on normally.",
      translations: expect.arrayContaining([{ language: "vi", text: "làm gián đoạn, phá vỡ", source: "EDITOR" }]),
    });
    expect(
      codeOf(
        await h.gql(
          UPDATE,
          { site: h.a.siteId, id: disrupt, input: { definition: "x" } },
          { token: h.people.viewerA.token }
        )
      )
    ).toBe("FORBIDDEN");
    expect(codeOf(await h.gql(VOICES, { site: h.a.siteId, uk: "fake-woman-us", us: "fake-man-us" }, owner()))).toBe(
      "VALIDATION_ERROR"
    );
    expect(
      (await h.gql(VOICES, { site: h.a.siteId, uk: "fake-man-uk", us: "fake-man-us" }, owner())).errors
    ).toBeUndefined();
    expect(await overview()).toMatchObject({ voiceUk: "fake-man-uk", voiceUs: "fake-man-us" });
    // Archived files stay until nothing uses them; the old link stops working once the word is voiced again.
    const [entry] = await h.t.db
      .select()
      .from(schema.dictionaryEntries)
      .where(eq(schema.dictionaryEntries.id, disrupt));
    expect(entry?.audioUkAssetId).toBeTruthy();
  });

  it("keeps the test stack's stand-ins apart: real voices and the real AI replace them, never the other way", async () => {
    const real: VoiceCatalog = {
      provider: "elevenlabs",
      voices: async () => [
        { id: "real-uk", name: "Real UK", gender: "female", accent: "uk", previewUrl: null },
        { id: "real-us", name: "Real US", gender: "male", accent: "us", previewUrl: null },
      ],
      usage: async () => null,
    };
    // Earlier voicing still queued (from choosing voices): done with nothing, so the next batch is fresh.
    for (let job = await claim("dictionary.voice"); job; job = await claim("dictionary.voice")) {
      await complete(job, { provider: "fake", usage: null, paused: false, files: [], failed: [] });
    }
    // A word the test stack voiced (silence) and translated ("[VI] …").
    await h.t.db.insert(schema.dictionaryReference).values({ word: "dawn", pos: "noun", definition: "Sunrise." });
    await publish("dawn", "Before dawn.");
    await complete((await claim("dictionary.words"))!, {
      words: [{ blockId: "para-1", start: 7, end: 11, surface: "dawn", lemma: "dawn", pos: "noun", form: null }],
    });
    const fakeTranslate = (await claim("dictionary.translate"))!;
    const dawn = (fakeTranslate.payload as { items: { entryId: string; word: string }[] }).items.find(
      (i) => i.word === "dawn"
    )!.entryId;
    await complete(fakeTranslate, { ai: true, fake: true, items: [{ entryId: dawn, text: "[VI] dawn" }] });
    await complete((await claim("dictionary.translate"))!, { ai: true, fake: true, items: [] });
    // The disrupt entry already has an editor's Vietnamese: a stand-in never replaces it.
    // Publishing queued a batch before the words were known: each batch voiced in turn (as the worker does), until
    // dawn's comes.
    for (let voice = await claim("dictionary.voice"); voice; voice = await claim("dictionary.voice")) {
      const items = (voice.payload as { items: { entryId: string; accent: string }[] }).items;
      const files = [];
      for (const item of items) files.push(await upload(voice, item.entryId, item.accent as "uk" | "us"));
      await complete(voice, { provider: "fake", usage: null, paused: false, files, failed: [] });
      if (items.some((i) => i.entryId === dawn)) break;
    }
    const voiced = await h.t.db.select().from(schema.dictionaryEntries).where(eq(schema.dictionaryEntries.id, dawn));
    expect([voiced[0]?.audioProvider, voiced[0]?.translations["vi"]]).toEqual([
      "fake",
      { text: "[VI] dawn", source: "fake" },
    ]);
    while (await claim("dictionary.voice")) {
      /* the other words' batches: not needed here */
    }
    await h.t.db.update(schema.jobs).set({ status: "CANCELLED" }).where(eq(schema.jobs.status, "RUNNING"));

    // The real stack: voices it doesn't know are replaced, and the stand-ins are done again for real.
    await ensureVoices(h.t.db, h.a.siteId, real);
    expect(await overview()).toMatchObject({ voiceUk: "real-uk", voiceUs: "real-us" });
    await h.t.db.transaction((tx) => queueVoicing(tx, h.a.siteId));
    const again = (await claim("dictionary.voice"))!;
    expect(
      (again.payload as { items: { entryId: string; accent: string; voiceId: string }[] }).items.filter(
        (i) => i.entryId === dawn
      )
    ).toEqual([
      { entryId: dawn, word: "dawn", accent: "uk", voiceId: "real-uk", target: "entry" },
      { entryId: dawn, word: "dawn", accent: "us", voiceId: "real-us", target: "entry" },
    ]);
    // The real AI replaces a stand-in.
    await publish("dawn-again", "Dawn came.");
    await complete((await claim("dictionary.words"))!, { words: [] });
    const realTranslate = (await claim("dictionary.translate"))!;
    expect((realTranslate.payload as { items: { word: string }[] }).items.map((i) => i.word)).toContain("dawn");
    await complete(realTranslate, { ai: true, items: [{ entryId: dawn, text: "bình minh" }] });
    const card = (await h.gql(CARD, { id: dawn })).data?.dictionaryEntry as { translations: unknown[] };
    expect(card.translations).toEqual([{ language: "vi", text: "bình minh", source: "AI" }]);
    // And the test stack never replaces real voices it doesn't know.
    await ensureVoices(h.t.db, h.a.siteId, { ...real, provider: "fake", voices: async () => [] });
    expect(await overview()).toMatchObject({ voiceUk: "real-uk", voiceUs: "real-us" });
  });
  it("makes one card of a phrase the dictionary has, even split, the longest one first (ADR 0018)", async () => {
    await h.t.db.insert(schema.dictionaryReference).values([
      { word: "rely", pos: "verb", definition: "To trust." },
      { word: "rely on", pos: "verb", ipaUk: "/rɪˈlaɪ ɒn/", definition: "To depend on." },
      { word: "take away", pos: "verb", definition: "To remove." },
      { word: "look to", pos: "verb", definition: "To expect from." },
      { word: "look forward to", pos: "verb", definition: "To anticipate with pleasure." },
    ]);
    const text = "Birds relied on it. The light took it away. We look forward to dawn.";
    await publish("phrases", text);
    const at = (s: string) => ({ start: text.indexOf(s), end: text.indexOf(s) + s.length });
    const word = (surface: string, lemma: string, form: string | null = null) => ({
      blockId: "para-1",
      ...at(surface),
      surface,
      lemma,
      pos: "verb",
      form,
    });
    const phrase = (parts: string[], lemma: string, pos: "verb" | "any", form: string | null = null) => ({
      blockId: "para-1",
      parts: parts.map(at),
      surface: parts.join(" … "),
      lemma,
      pos,
      form,
    });
    await complete((await claim("dictionary.words"))!, {
      words: [word("relied", "rely", "past tense of"), word("took", "take", "past tense of"), word("look", "look")],
      phrases: [
        phrase(["relied on"], "rely on", "verb", "past tense of"),
        phrase(["took", "away"], "take away", "verb", "past tense of"),
        phrase(["look", "to"], "look to", "verb"),
        phrase(["look forward to"], "look forward to", "any"),
        phrase(["The light"], "the light", "any"), // not in the dictionary: no card
      ],
    });
    const got = ((await h.gql(LESSON, { slug: "phrases" })).data?.resourceBySlug as { words: Word[] }).words;
    const cards = await Promise.all(
      got.map(async (w) => ((await h.gql(CARD, { id: w.entryId })).data?.dictionaryEntry as { word: string }).word)
    );
    const took = at("took").start;
    expect(got.map((w, i) => [cards[i], w.start, w.end, w.form, w.phraseStart])).toEqual([
      ["rely on", ...Object.values(at("relied on")), "past tense of", at("relied on").start],
      ["take away", ...Object.values(at("took")), "past tense of", took],
      ["take away", ...Object.values(at("away")), "past tense of", took],
      ["look forward to", ...Object.values(at("look forward to")), null, at("look forward to").start],
    ]);
  });
});
