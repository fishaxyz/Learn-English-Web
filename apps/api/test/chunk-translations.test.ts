import { testDatabaseUrl } from "@english/database/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RichTextDocument } from "../src/modules/rich-text";
import { codeOf, createHarness, type Harness } from "./helpers";

// Chunk-by-chunk translations (ADR 0021): the approved Analysis Mode chunks of each sentence get their own
// translations, made by the worker (this test) and approved as they come (ADR 0032; editors can edit and approve them
// again), and shown to learners once published. They belong to their chunks: when a sentence's chunks change, its
// chunk translation is made again.

const CREATE = `mutation($input: CreateResourceInput!) { createResource(input: $input) { id localizations { id } } }`;
const CLAIM = (type: string) => `mutation { claimJob(types: ["${type}"]) { id payload claimToken } }`;
const COMPLETE = `mutation($job: ID!, $token: String!, $result: JobPayload!) { completeJob(jobId: $job, claimToken: $token, result: $result) }`;
const ANALYSE = `mutation($loc: ID!) { draftAnalysis(localizationId: $loc) }`;
const APPROVE_ANALYSIS = `mutation($loc: ID!, $items: [AnalysisApproval!]!) { approveAnalyses(localizationId: $loc, items: $items) }`;
const ANALYSIS = `query($id: ID!) { editorialResource(id: $id) { localizations { draft { analysis { sentences { start analysis { id } } } } } } }`;
const STATE = `query($id: ID!, $locale: String!) { editorialResource(id: $id) { localizations { draft { lockVersion
  chunkTranslations(locale: $locale) { state unanalysed sentences { start source translationId status autoApproved
  chunks { start end role source text } } } } } } }`;
const DRAFT_IT = `mutation($loc: ID!, $locale: String!, $redo: Boolean) { draftChunkTranslations(localizationId: $loc, locale: $locale, redoDrafts: $redo) }`;
const APPROVE = `mutation($loc: ID!, $items: [ChunkTranslationApproval!]!) { approveChunkTranslations(localizationId: $loc, locale: "vi", items: $items) }`;
const UPDATE = `mutation($input: UpdateDraftInput!) { updateDraft(input: $input) { id } }`;
const PUBLISH_NOW = `mutation($id: ID!, $v: Int!) { publishNow(localizationId: $id, lockVersion: $v) { id } }`;
const PUBLIC = `query { resourceBySlug(kind: READING, slug: "chunked") { ... on ReadingResource {
  chunkTranslations { locale blockId start end chunks { start end role text } } } } }`;

const doc = (text: string): RichTextDocument => ({
  type: "doc",
  content: [{ type: "paragraph", attrs: { id: "para-1" }, content: [{ type: "text", text }] }],
});

const FIRST = "Street lamps make the sky brighter.";
const SECOND = "Birds sing.";
const TEXT = `${FIRST} ${SECOND}`;
const part = (role: string, sentence: string, word: string, offset = 0) => ({
  role,
  start: offset + sentence.indexOf(word),
  end: offset + sentence.indexOf(word) + word.length,
});
const FIRST_PARTS = [
  part("S", FIRST, "Street lamps"),
  part("V", FIRST, "make"),
  part("O", FIRST, "the sky"),
  part("C", FIRST, "brighter"),
];
const SECOND_PARTS = [part("S", SECOND, "Birds", 36), part("V", SECOND, "sing", 36)];

type Piece = { start: number; end: number; role: string; source: string; text: string | null };
type Sentence = {
  start: number;
  source: string;
  translationId: string | null;
  status: string | null;
  autoApproved: boolean;
  chunks: Piece[];
};
type Job = {
  id: string;
  claimToken: string;
  payload: { sentences: { start: number; text: string; translation: string | null; chunks: Piece[] }[] };
};

describe.skipIf(!testDatabaseUrl)("chunk-by-chunk translations", () => {
  let h: Harness;
  let resourceId: string;
  let localizationId: string;
  beforeAll(async () => {
    h = await createHarness();
  }, 60_000);
  afterAll(async () => h?.drop());

  const owner = () => ({ token: h.people.ownerA.token });
  const draft = async (locale = "vi") =>
    (
      (await h.gql(STATE, { id: resourceId, locale }, owner())).data?.editorialResource as {
        localizations: {
          draft: {
            lockVersion: number;
            chunkTranslations: { state: string; unanalysed: number; sentences: Sentence[] };
          };
        }[];
      }
    ).localizations[0]!.draft;
  const claim = async (type: string) => (await h.gql(CLAIM(type), {}, { worker: true })).data?.claimJob as Job | null;
  const complete = (job: { id: string; claimToken: string }, result: object) =>
    h.gql(COMPLETE, { job: job.id, token: job.claimToken, result }, { worker: true });
  const analysisIds = async () =>
    (
      (await h.gql(ANALYSIS, { id: resourceId }, owner())).data?.editorialResource as {
        localizations: { draft: { analysis: { sentences: { start: number; analysis: { id: string } | null }[] } } }[];
      }
    ).localizations[0]!.draft.analysis.sentences.map((s) => s.analysis?.id);

  it("translates the chunks of sentences whose analysis is approved", async () => {
    const created = await h.gql(
      CREATE,
      { input: { siteId: h.a.siteId, kind: "READING", slug: "chunked", title: "Chunked", body: doc(TEXT) } },
      owner()
    );
    expect(created.errors).toBeUndefined();
    ({ id: resourceId } = created.data?.createResource as { id: string });
    localizationId = (created.data?.createResource as { localizations: { id: string }[] }).localizations[0]!.id;

    // Nothing to translate before Analysis Mode has approved chunks; and only Vietnamese for now.
    expect(codeOf(await h.gql(DRAFT_IT, { loc: localizationId, locale: "vi" }, owner()))).toBe("VALIDATION_ERROR");
    expect(codeOf(await h.gql(DRAFT_IT, { loc: localizationId, locale: "fr" }, owner()))).toBe("VALIDATION_ERROR");
    expect((await draft()).chunkTranslations.unanalysed).toBe(2);

    // Analysis Mode: the worker analyses the first sentence only (approved as it comes).
    await h.gql(ANALYSE, { loc: localizationId }, owner());
    const analysis = (await claim("analysis.draft"))!;
    await complete(analysis, {
      sentences: [{ blockId: "para-1", start: 0, parts: FIRST_PARTS, clauses: [], unsure: false }],
    });
    expect((await draft()).chunkTranslations.unanalysed).toBe(1);

    expect((await h.gql(DRAFT_IT, { loc: localizationId, locale: "vi" }, owner())).data).toEqual({
      draftChunkTranslations: true,
    });
    const job = (await claim("translations.chunks"))!;
    expect(job.payload.sentences).toHaveLength(1);
    expect(job.payload.sentences[0]!.chunks.map((c) => [c.role, c.source, c.start])).toEqual([
      ["S", "Street lamps", 0],
      ["V", "make", 13],
      ["O", "the sky", 18],
      ["C", "brighter", 26],
    ]);
    // A sentence it wasn't asked about is dropped; the right one is kept, approved as it comes.
    await complete(job, {
      ai: true,
      items: [
        { blockId: "para-1", start: 0, texts: ["Đèn đường", "làm cho", "bầu trời", "sáng hơn"] },
        { blockId: "para-1", start: 36, texts: ["Chim"] },
      ],
    });
    const [sentence] = (await draft()).chunkTranslations.sentences;
    expect([sentence!.status, sentence!.autoApproved]).toEqual(["APPROVED", true]);
    expect(sentence!.chunks.map((c) => c.text)).toEqual(["Đèn đường", "làm cho", "bầu trời", "sáng hơn"]);
  });

  it("lets editors approve with edits, and drafts again when a sentence's chunks change", async () => {
    const [sentence] = (await draft()).chunkTranslations.sentences;
    const id = sentence!.translationId!;
    expect(
      codeOf(await h.gql(APPROVE, { loc: localizationId, items: [{ id, texts: ["Đèn đường", "làm"] }] }, owner()))
    ).toBe("VALIDATION_ERROR"); // one translation per chunk
    const ok = await h.gql(
      APPROVE,
      { loc: localizationId, items: [{ id, texts: ["Đèn đường", "làm cho", "bầu trời đêm", "sáng hơn"] }] },
      owner()
    );
    expect(ok.data).toEqual({ approveChunkTranslations: 1 });
    expect((await draft()).chunkTranslations.sentences[0]!.autoApproved).toBe(false); // the editor's now

    // The editor changes the first sentence's chunks in Analysis Mode: its chunk translation no longer fits.
    const [firstId] = await analysisIds();
    const merged = [part("S", FIRST, "Street lamps"), part("V", FIRST, "make the sky brighter")];
    await h.gql(
      APPROVE_ANALYSIS,
      { loc: localizationId, items: [{ id: firstId, parts: merged, clauses: [] }] },
      owner()
    );
    const stale = (await draft()).chunkTranslations.sentences[0]!;
    expect([stale.translationId, stale.chunks.map((c) => c.text)]).toEqual([null, [null, null]]);
    await h.gql(DRAFT_IT, { loc: localizationId, locale: "vi" }, owner());
    const again = (await claim("translations.chunks"))!;
    await complete(again, {
      ai: true,
      items: [{ blockId: "para-1", start: 0, texts: ["Đèn đường", "làm bầu trời sáng hơn"] }],
    });
    expect((await draft()).chunkTranslations.sentences[0]!.chunks.map((c) => c.text)).toEqual([
      "Đèn đường",
      "làm bầu trời sáng hơn",
    ]);
  });

  it("follows the script, and shows learners the chunk translations once published", async () => {
    const d = await draft();
    const saved = await h.gql(
      UPDATE,
      { input: { localizationId, lockVersion: d.lockVersion, body: doc(`Today. ${TEXT}`) } },
      owner()
    );
    expect(saved.errors).toBeUndefined();
    // The sentence moved by 7: its analysis and chunk translation moved with it.
    const [moved] = (await draft()).chunkTranslations.sentences;
    expect([moved!.start, moved!.status]).toEqual([7, "APPROVED"]);
    await h.gql(
      APPROVE,
      { loc: localizationId, items: [{ id: moved!.translationId, texts: ["Đèn đường", "làm bầu trời sáng hơn"] }] },
      owner()
    );

    // The new sentence was sent to be analysed: publishing waits for it (ADR 0032).
    const now = await draft();
    expect(
      (await h.gql(PUBLISH_NOW, { id: localizationId, v: now.lockVersion }, owner())).errors?.[0]?.message
    ).toMatch(/still being made/);
    await complete((await claim("analysis.draft"))!, { sentences: [] });
    expect((await h.gql(PUBLISH_NOW, { id: localizationId, v: now.lockVersion }, owner())).errors).toBeUndefined();
    const shown = (await h.gql(PUBLIC)).data?.resourceBySlug as {
      chunkTranslations: { locale: string; start: number; chunks: { role: string; text: string }[] }[];
    };
    expect(shown.chunkTranslations.map((c) => [c.locale, c.start, c.chunks.map((x) => `${x.role}:${x.text}`)])).toEqual(
      [["vi", 7, ["S:Đèn đường", "V:làm bầu trời sáng hơn"]]]
    );
  });
});
