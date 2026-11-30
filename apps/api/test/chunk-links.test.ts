import { testDatabaseUrl } from "@english/database/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { relocate } from "../src/modules/translations/chunk-links";
import type { RichTextDocument } from "../src/modules/rich-text";
import { codeOf, createHarness, type Harness } from "./helpers";

// Chunk links (ADR 0022): each approved Analysis Mode chunk is linked to its piece of the sentence translation, by
// the worker (this test) after translating or on request; links that don't fit are dropped, an editor's edit keeps
// the ones still there, and learners get only links whose chunks are still approved.

const CREATE = `mutation($input: CreateResourceInput!) { createResource(input: $input) { id localizations { id } } }`;
const CLAIM = (type: string) => `mutation { claimJob(types: ["${type}"]) { id payload claimToken } }`;
const COMPLETE = `mutation($job: ID!, $token: String!, $result: JobPayload!) { completeJob(jobId: $job, claimToken: $token, result: $result) }`;
const ANALYSE = `mutation($loc: ID!) { draftAnalysis(localizationId: $loc) }`;
const APPROVE_ANALYSIS = `mutation($loc: ID!, $items: [AnalysisApproval!]!) { approveAnalyses(localizationId: $loc, items: $items) }`;
const ANALYSIS_IDS = `query($id: ID!) { editorialResource(id: $id) { localizations { draft { analysis { sentences { analysis { id } } } } } } }`;
const TRANSLATE = `mutation($loc: ID!) { translateDraft(localizationId: $loc, locale: "vi") }`;
const STATE = `query($id: ID!) { editorialResource(id: $id) { localizations { draft { lockVersion
  translations(locale: "vi") { linking unlinked sentences { translation { id text chunkLinks { start end targetStart targetEnd } } } } } } } }`;
const LINK = `mutation($loc: ID!, $redo: Boolean) { linkTranslationChunks(localizationId: $loc, locale: "vi", redo: $redo) }`;
const APPROVE = `mutation($loc: ID!, $items: [TranslationApproval!]!) { approveTranslations(localizationId: $loc, items: $items) }`;
const PUBLISH_NOW = `mutation($id: ID!, $v: Int!) { publishNow(localizationId: $id, lockVersion: $v) { id } }`;
const PUBLIC = `query { resourceBySlug(kind: READING, slug: "linked-chunks") { ... on ReadingResource {
  translations { text chunkLinks { start end targetStart targetEnd } } } } }`;

const SOURCE = "For most of the Earth's history, the planet followed a reliable rhythm.";
const TEXT = "Trong phần lớn lịch sử Trái Đất, hành tinh này tuân theo một nhịp điệu đáng tin cậy.";
const doc: RichTextDocument = {
  type: "doc",
  content: [{ type: "paragraph", attrs: { id: "para-1" }, content: [{ type: "text", text: SOURCE }] }],
};
const cp = (text: string, piece: string) => {
  const at = [...text.slice(0, text.indexOf(piece))].length;
  return [at, at + [...piece].length] as const;
};
const part = (role: string, piece: string) => {
  const [start, end] = cp(SOURCE, piece);
  return { role, start, end };
};
const PARTS = [
  part("A", "For most of the Earth's history"),
  part("S", "the planet"),
  part("V", "followed"),
  part("O", "a reliable rhythm"),
];
const link = (chunk: string, piece: string) => {
  const [start, end] = cp(SOURCE, chunk);
  const [targetStart, targetEnd] = cp(TEXT, piece);
  return { start, end, targetStart, targetEnd };
};

type Link = { start: number; end: number; targetStart: number; targetEnd: number };
type Job = {
  id: string;
  claimToken: string;
  payload: { items: { id: string; text: string; chunks: { start: number; end: number; source: string }[] }[] };
};

describe("relocating chunk links after an edit", () => {
  it("keeps the links whose words are still in the translation, wherever they moved", () => {
    const links = [link("the planet", "hành tinh này"), link("followed", "tuân theo")];
    const edited = "Hành tinh này đã luôn tuân theo một nhịp điệu.";
    const chars = [...edited];
    expect(relocate(TEXT, edited, links).map((l) => chars.slice(l.targetStart, l.targetEnd).join(""))).toEqual([
      "tuân theo",
    ]); // "hành tinh này" is now "Hành tinh này": not the same words
  });
});

describe.skipIf(!testDatabaseUrl)("chunk links", () => {
  let h: Harness;
  let resourceId: string;
  let localizationId: string;
  beforeAll(async () => {
    h = await createHarness();
  }, 60_000);
  afterAll(async () => h?.drop());

  const owner = () => ({ token: h.people.ownerA.token });
  const draft = async () =>
    (
      (await h.gql(STATE, { id: resourceId }, owner())).data?.editorialResource as {
        localizations: {
          draft: {
            lockVersion: number;
            translations: {
              linking: boolean;
              unlinked: number;
              sentences: { translation: { id: string; text: string; chunkLinks: Link[] } | null }[];
            };
          };
        }[];
      }
    ).localizations[0]!.draft;
  const claim = async (type: string) => (await h.gql(CLAIM(type), {}, { worker: true })).data?.claimJob as Job | null;
  const complete = (job: { id: string; claimToken: string }, result: object) =>
    h.gql(COMPLETE, { job: job.id, token: job.claimToken, result }, { worker: true });
  const analysisId = async () =>
    (
      (await h.gql(ANALYSIS_IDS, { id: resourceId }, owner())).data?.editorialResource as {
        localizations: { draft: { analysis: { sentences: { analysis: { id: string } }[] } } }[];
      }
    ).localizations[0]!.draft.analysis.sentences[0]!.analysis.id;

  it("links the approved chunks after translating, keeping only links that fit", async () => {
    const created = await h.gql(
      CREATE,
      { input: { siteId: h.a.siteId, kind: "READING", slug: "linked-chunks", title: "Linked", body: doc } },
      owner()
    );
    expect(created.errors).toBeUndefined();
    ({ id: resourceId } = created.data?.createResource as { id: string });
    localizationId = (created.data?.createResource as { localizations: { id: string }[] }).localizations[0]!.id;

    // The chunks come from Analysis Mode: approved first.
    await h.gql(ANALYSE, { loc: localizationId }, owner());
    await complete((await claim("analysis.draft"))!, {
      sentences: [{ blockId: "para-1", start: 0, parts: PARTS, clauses: [], unsure: false }],
    });
    await h.gql(
      APPROVE_ANALYSIS,
      { loc: localizationId, items: [{ id: await analysisId(), parts: PARTS, clauses: [] }] },
      owner()
    );
    // Nothing translated yet: nothing to link.
    expect(codeOf(await h.gql(LINK, { loc: localizationId }, owner()))).toBe("CONFLICT");

    await h.gql(TRANSLATE, { loc: localizationId }, owner());
    await complete((await claim("translations.translate"))!, {
      ai: true,
      items: [{ blockId: "para-1", start: 0, text: TEXT }],
    });
    // The links are drafted next, on their own.
    expect((await draft()).translations).toMatchObject({ linking: true, unlinked: 1 });
    const job = (await claim("translations.chunklinks"))!;
    const [item] = job.payload.items;
    expect(item!.chunks.map((c) => c.source)).toEqual([
      "For most of the Earth's history",
      "the planet",
      "followed",
      "a reliable rhythm",
    ]);
    const notAChunk = { start: 0, end: 3, targetStart: 0, targetEnd: 5 };
    await complete(job, {
      ai: true,
      items: [
        {
          id: item!.id,
          links: [
            link("For most of the Earth's history", "Trong phần lớn lịch sử Trái Đất"),
            link("the planet", "hành tinh này"),
            notAChunk,
          ],
        },
      ],
    });
    const t = (await draft()).translations;
    expect(t).toMatchObject({ linking: false, unlinked: 0 });
    expect(t.sentences[0]!.translation!.chunkLinks).toEqual([
      link("For most of the Earth's history", "Trong phần lớn lịch sử Trái Đất"),
      link("the planet", "hành tinh này"),
    ]);
  });

  it("keeps links through an editor's edit, and hides links whose chunk is no longer approved", async () => {
    const t = (await draft()).translations.sentences[0]!.translation!;
    const edited = TEXT.replace("Trong phần lớn", "Trong hầu hết");
    await h.gql(APPROVE, { loc: localizationId, items: [{ id: t.id, text: edited }] }, owner());
    const kept = (await draft()).translations.sentences[0]!.translation!;
    const chars = [...kept.text];
    expect(kept.chunkLinks.map((l) => chars.slice(l.targetStart, l.targetEnd).join(""))).toEqual(["hành tinh này"]);

    // The editor merges two chunks in Analysis Mode: "the planet" is no longer a chunk, so learners don't get its link.
    const merged = [PARTS[0]!, { role: "S", start: PARTS[1]!.start, end: PARTS[2]!.end }, PARTS[3]!];
    await h.gql(
      APPROVE_ANALYSIS,
      { loc: localizationId, items: [{ id: await analysisId(), parts: merged, clauses: [] }] },
      owner()
    );
    expect((await draft()).translations.unlinked).toBe(1);
    const d = await draft();
    expect((await h.gql(PUBLISH_NOW, { id: localizationId, v: d.lockVersion }, owner())).errors).toBeUndefined();
    const shown = (await h.gql(PUBLIC)).data?.resourceBySlug as { translations: { chunkLinks: Link[] }[] };
    expect(shown.translations[0]!.chunkLinks).toEqual([]);
  });
});
