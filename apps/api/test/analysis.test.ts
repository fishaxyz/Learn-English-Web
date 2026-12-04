import { testDatabaseUrl } from "@english/database/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RichTextDocument } from "../src/modules/rich-text";
import { codeOf, createHarness, type Harness } from "./helpers";

// Analysis Mode (ADR 0019): an editor asks for a draft, the worker (this test) sends back each sentence's parts and
// clauses, approved as they come (ADR 0032); editors correct and approve them again, and learners see approved ones
// once published. When the script
// changes, unchanged sentences keep their analysis (moved with them) and changed ones are drafted again.

const CREATE = `mutation($input: CreateResourceInput!) { createResource(input: $input) { id localizations { id } } }`;
const CLAIM = `mutation { claimJob(types: ["analysis.draft"]) { id payload claimToken } }`;
const COMPLETE = `mutation($job: ID!, $token: String!, $result: JobPayload!) { completeJob(jobId: $job, claimToken: $token, result: $result) }`;
const STATE = `query($id: ID!) { editorialResource(id: $id) { localizations { draft { lockVersion
  analysis { state sentences { blockId start end source analysis { id unsure status autoApproved parts { role start end }
  clauses { kind role start end } } } } } } } }`;
const DRAFT_IT = `mutation($loc: ID!, $redo: Boolean) { draftAnalysis(localizationId: $loc, redoDrafts: $redo) }`;
const APPROVE = `mutation($loc: ID!, $items: [AnalysisApproval!]!) { approveAnalyses(localizationId: $loc, items: $items) }`;
const UPDATE = `mutation($input: UpdateDraftInput!) { updateDraft(input: $input) { id } }`;
const PUBLISH_NOW = `mutation($id: ID!, $v: Int!) { publishNow(localizationId: $id, lockVersion: $v) { id } }`;
const PUBLIC = `query($slug: String!) { resourceBySlug(kind: READING, slug: $slug) { ... on ReadingResource {
  analysis { blockId start end parts { role start end } clauses { kind role start end } } } } }`;

const doc = (...paragraphs: string[]): RichTextDocument => ({
  type: "doc",
  content: paragraphs.map((text, i) => ({
    type: "paragraph",
    attrs: { id: `para-${i + 1}` },
    content: [{ type: "text", text }],
  })),
});

type Part = { role: string; start: number; end: number };
type Clause = { kind: string; role: string | null; start: number; end: number };
type Analysis = {
  id: string;
  unsure: boolean;
  status: string;
  autoApproved: boolean;
  parts: Part[];
  clauses: Clause[];
};
type Sentence = { blockId: string; start: number; end: number; source: string; analysis: Analysis | null };
type Job = {
  id: string;
  claimToken: string;
  payload: { sentences: { blockId: string; start: number; text: string }[] };
};

describe.skipIf(!testDatabaseUrl)("Analysis Mode", () => {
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
        localizations: { draft: { lockVersion: number; analysis: { state: string; sentences: Sentence[] } } }[];
      }
    ).localizations[0]!.draft;
  const claim = async () => (await h.gql(CLAIM, {}, { worker: true })).data?.claimJob as Job | null;
  const complete = (job: Job, sentences: object[]) =>
    h.gql(COMPLETE, { job: job.id, token: job.claimToken, result: { sentences } }, { worker: true });

  // "Lamps attract insects. Birds sing when it is dark." — what the worker's grammar finds.
  const TEXT = "Lamps attract insects. Birds sing when it is dark.";
  const span = (s: string, from = 0) => ({ start: TEXT.indexOf(s, from), end: TEXT.indexOf(s, from) + s.length });
  const first = {
    blockId: "para-1",
    start: 0,
    parts: [
      { role: "S", ...span("Lamps") },
      { role: "V", ...span("attract") },
      { role: "O", ...span("insects") },
    ],
    clauses: [],
    unsure: false,
  };
  const second = {
    blockId: "para-1",
    start: 23,
    parts: [
      { role: "S", ...span("Birds") },
      { role: "V", ...span("sing") },
      { role: "S", ...span("it") },
      { role: "V", ...span("is") },
      { role: "C", ...span("dark") },
    ],
    clauses: [{ kind: "adverbial", role: "A", ...span("when it is dark") }],
    unsure: true,
  };

  it("drafts on request, keeps drafts that fit their sentences, and lets editors correct and approve them", async () => {
    const created = await h.gql(
      CREATE,
      { input: { siteId: h.a.siteId, kind: "READING", slug: "analysed", title: "Analysed", body: doc(TEXT) } },
      owner()
    );
    expect(created.errors).toBeUndefined();
    ({ id: resourceId } = created.data?.createResource as { id: string });
    localizationId = (created.data?.createResource as { localizations: { id: string }[] }).localizations[0]!.id;

    expect((await draft()).analysis.state).toBe("IDLE");
    expect((await h.gql(DRAFT_IT, { loc: localizationId }, owner())).data).toEqual({ draftAnalysis: true });
    expect(codeOf(await h.gql(DRAFT_IT, { loc: localizationId }, owner()))).toBe("CONFLICT");
    const job = (await claim())!;
    expect(job.payload.sentences).toEqual([
      { blockId: "para-1", start: 0, text: "Lamps attract insects." },
      { blockId: "para-1", start: 23, text: "Birds sing when it is dark." },
    ]);
    // A draft whose parts overlap is dropped; a sentence that isn't there is ignored.
    const overlapping = { ...first, parts: [...first.parts, { role: "A", ...span("attract insects") }] };
    expect(
      (await complete(job, [overlapping, second, { ...first, start: 99, parts: [], clauses: [] }])).errors
    ).toBeUndefined();
    const sentences = (await draft()).analysis.sentences;
    expect(sentences[0]!.analysis).toBeNull();
    expect(sentences[1]!.analysis).toMatchObject({
      status: "APPROVED",
      autoApproved: true,
      unsure: true, // counted for editors to look at
      clauses: [{ kind: "ADVERBIAL", role: "A", ...span("when it is dark") }],
    });

    // Drafting again fills the gap.
    expect((await h.gql(DRAFT_IT, { loc: localizationId }, owner())).data).toEqual({ draftAnalysis: true });
    const again = (await claim())!;
    expect(again.payload.sentences.map((s) => s.start)).toEqual([0]);
    await complete(again, [first]);

    // The editor corrects the second sentence ("dark" is the clause's Complement; "it" its Subject) and approves.
    const [one, two] = (await draft()).analysis.sentences.map((s) => s.analysis!);
    const bad = await h.gql(
      APPROVE,
      { loc: localizationId, items: [{ id: two!.id, parts: [{ role: "S", start: 0, end: 5 }], clauses: [] }] },
      owner()
    );
    expect(codeOf(bad)).toBe("VALIDATION_ERROR"); // outside its sentence
    const fixed = {
      id: two!.id,
      parts: second.parts,
      clauses: [{ kind: "ADVERBIAL", role: "A", ...span("when it is dark") }],
    };
    const ok = await h.gql(
      APPROVE,
      { loc: localizationId, items: [fixed, { id: one!.id, parts: first.parts, clauses: [] }] },
      owner()
    );
    expect(ok.data).toEqual({ approveAnalyses: 2 });
    expect((await draft()).analysis.sentences.map((s) => [s.analysis?.status, s.analysis?.autoApproved])).toEqual([
      ["APPROVED", false],
      ["APPROVED", false],
    ]);
    // Learners can't.
    expect(codeOf(await h.gql(APPROVE, { loc: localizationId, items: [fixed] }))).toBe("UNAUTHENTICATED");
  });

  it("follows the script: an unchanged sentence keeps its analysis, moved with it; a changed one is drafted again", async () => {
    const d = await draft();
    const saved = await h.gql(
      UPDATE,
      {
        input: {
          localizationId,
          lockVersion: d.lockVersion,
          body: doc(`Today, birds sing when it is dark. ${"Lamps attract insects."}`),
        },
      },
      owner()
    );
    expect(saved.errors).toBeUndefined();
    const after = (await draft()).analysis.sentences;
    const kept = after.find((s) => s.source === "Lamps attract insects.")!;
    expect(kept.start).toBe(35);
    expect(kept.analysis).toMatchObject({ status: "APPROVED", parts: [{ role: "S", start: 35, end: 40 }, {}, {}] });
    expect(after.find((s) => s.source.startsWith("Today"))!.analysis).toBeNull();
    const job = (await claim())!;
    expect(job.payload.sentences).toEqual([
      { blockId: "para-1", start: 0, text: "Today, birds sing when it is dark." },
    ]);
    await complete(job, []);
  });

  it("shows learners only approved analyses of the published lesson", async () => {
    const d = await draft();
    expect((await h.gql(PUBLISH_NOW, { id: localizationId, v: d.lockVersion }, owner())).errors).toBeUndefined();
    const shown = (await h.gql(PUBLIC, { slug: "analysed" })).data?.resourceBySlug as {
      analysis: { start: number; parts: Part[] }[];
    };
    expect(shown.analysis).toEqual([
      {
        blockId: "para-1",
        start: 35,
        end: 57,
        parts: [
          { role: "S", start: 35, end: 40 },
          { role: "V", start: 41, end: 48 },
          { role: "O", start: 49, end: 56 },
        ],
        clauses: [],
      },
    ]);
  });
});
