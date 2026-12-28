import { testDatabaseUrl } from "@english/database/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanPrompt, normalize } from "../src/modules/writing/sentence-bank";
import { codeOf, createHarness, type Harness } from "./helpers";

// The sentence bank (ADR 0048): an admin asks for "Build a sentence" prompts, the worker (this test) sends them back,
// the admin edits and approves them; learners get random approved ones, and live AI prompts when there are none.

const BANK = `query($siteId: ID!, $level: CefrLevel, $topic: SentenceTopic, $status: WritingQuestionStatus) {
  sentenceBank(siteId: $siteId, level: $level, topic: $topic, status: $status) {
    state added counts { level topic status count } prompts { id level topic prompt answer status } } }`;
const GENERATE = `mutation($siteId: ID!, $level: CefrLevel!, $topic: SentenceTopic!, $count: Int!) {
  generateSentencePrompts(siteId: $siteId, level: $level, topic: $topic, count: $count) }`;
const EDIT = `mutation($siteId: ID!, $id: ID!, $prompt: String!, $answer: String!, $topic: SentenceTopic!) {
  updateSentencePrompt(siteId: $siteId, id: $id, prompt: $prompt, answer: $answer, topic: $topic) { prompt answer topic } }`;
const STATUS = `mutation($siteId: ID!, $ids: [ID!]!, $status: WritingQuestionStatus!) {
  setSentencePromptStatus(siteId: $siteId, ids: $ids, status: $status) }`;
const DELETE = `mutation($siteId: ID!, $ids: [ID!]!) { deleteSentencePrompts(siteId: $siteId, ids: $ids) }`;
const PRACTICE = `mutation($level: CefrLevel!, $topic: SentenceTopic, $exclude: [ID!]) {
  newSentencePrompts(level: $level, topic: $topic, exclude: $exclude) { id prompt answer } }`;
const CLAIM = `mutation($types: [String!]!) { claimJob(types: $types) { id payload claimToken } }`;
const COMPLETE = `mutation($job: ID!, $token: String!, $result: JobPayload!) {
  completeJob(jobId: $job, claimToken: $token, result: $result) }`;

type Job = { id: string; claimToken: string; payload: Record<string, unknown> };
type Item = { id: string; level: string; topic: string; prompt: string; answer: string; status: string };
const LIVE = [{ prompt: "We / eat / lunch / noon", answer: "We eat lunch at noon." }];

describe("the sentence bank's rules", () => {
  it("compares prompts without case, spacing or end punctuation", () => {
    expect(normalize(" Who /greet/ New  hires? ")).toBe("who / greet / new hires");
  });
  it("needs two word groups and an answer that ends like a sentence", () => {
    expect(cleanPrompt(" I / go  / work ", " I go to work. ")).toEqual({
      prompt: "I / go / work",
      answer: "I go to work.",
    });
    expect(() => cleanPrompt("no slashes", "I go.")).toThrow(/two word groups/);
    expect(() => cleanPrompt("I / go", "I go")).toThrow(/end with/);
  });
});

describe.skipIf(!testDatabaseUrl)("the sentence bank (ADR 0048)", () => {
  let h: Harness;
  let liveCalls = 0;
  beforeAll(async () => {
    h = await createHarness({
      writing: {
        check: async () => {
          throw new Error("unused");
        },
        review: async () => ({ comment: "", relevance: null }),
        rewrite: async () => ({ natural: { text: "", note: "" }, academic: { text: "", note: "" } }),
        question: async () => "",
        hints: async () => ({ ideas: [], words: [], structures: [], starter: { text: "", translation: "" } }),
        speakingAnswer: async () => ({ answer: "x", fixes: [], tip: "" }),
        chat: async () => ({ reply: "", correction: null }),
        sentencePrompts: async () => {
          liveCalls++;
          return LIVE;
        },
        checkBuilt: async () => {
          throw new Error("unused");
        },
      },
    });
  }, 60_000);
  afterAll(async () => h?.drop());

  const owner = () => ({ token: h.people.ownerA.token });
  const site = () => h.a.siteId;
  const bank = async (vars: Record<string, unknown> = {}) =>
    (await h.gql(BANK, { siteId: site(), ...vars }, owner())).data?.sentenceBank as {
      state: string;
      added: number | null;
      counts: { level: string; topic: string; status: string; count: number }[];
      prompts: Item[];
    };
  const claim = async () =>
    (await h.gql(CLAIM, { types: ["writing.sentences"] }, { worker: true })).data?.claimJob as Job | null;
  const complete = (job: Job, result: unknown) =>
    h.gql(COMPLETE, { job: job.id, token: job.claimToken, result }, { worker: true });

  it("is for owners and admins only", async () => {
    for (const person of [h.people.editorA, h.people.reviewerA, h.people.viewerA]) {
      expect(codeOf(await h.gql(BANK, { siteId: site() }, { token: person.token }))).toBe("FORBIDDEN");
      const asked = { siteId: site(), level: "B1", topic: "WORK", count: 2 };
      expect(codeOf(await h.gql(GENERATE, asked, { token: person.token }))).toBe("FORBIDDEN");
    }
    expect(codeOf(await h.gql(BANK, { siteId: site() }))).toBe("UNAUTHENTICATED");
  });

  it("drafts in the background, skips repeats, and learners get approved prompts (or live ones without)", async () => {
    // Nothing approved yet: the AI writes them live.
    const live = (await h.gql(PRACTICE, { level: "A2", topic: "WORK" })).data?.newSentencePrompts;
    expect(live).toEqual([{ id: null, ...LIVE[0] }]);
    expect(liveCalls).toBe(1);

    expect((await bank()).state).toBe("IDLE");
    const tooMany = { siteId: site(), level: "A2", topic: "WORK", count: 21 };
    expect(codeOf(await h.gql(GENERATE, tooMany, owner()))).toBe("VALIDATION_ERROR");
    const asked = await h.gql(GENERATE, { siteId: site(), level: "A2", topic: "WORK", count: 3 }, owner());
    expect(asked.data).toEqual({ generateSentencePrompts: true });
    expect((await bank()).state).toBe("WORKING");
    const busy = { siteId: site(), level: "B1", topic: "FOOD", count: 1 };
    expect(codeOf(await h.gql(GENERATE, busy, owner()))).toBe("CONFLICT");

    const job = (await claim())!;
    expect(job.payload).toMatchObject({ level: "A2", topic: "work", count: 3, avoid: [] });
    const done = await complete(job, {
      ai: true,
      prompts: [
        { prompt: "Who / greet / new hires / Monday morning?", answer: "Who greets the new hires on Monday morning?" },
        { prompt: "I / go / work / bus", answer: "I go to work by bus." },
        { prompt: "who / GREET / new hires / monday morning", answer: "Who greets the new hires on Monday morning?" },
        { prompt: "no slashes here", answer: "Bad." },
      ],
    });
    expect(done.errors).toBeUndefined();
    const drafts = await bank({ level: "A2" });
    expect(drafts.state).toBe("DONE");
    expect(drafts.added).toBe(2);
    expect(drafts.prompts.map((p) => [p.topic, p.status])).toEqual([
      ["WORK", "DRAFT"],
      ["WORK", "DRAFT"],
    ]);
    expect(drafts.counts).toEqual([{ level: "A2", topic: "WORK", status: "DRAFT", count: 2 }]);

    // Drafts aren't for learners: still live.
    await h.gql(PRACTICE, { level: "A2", topic: "WORK" });
    expect(liveCalls).toBe(2);

    // The next job is told what the level already has.
    await h.gql(GENERATE, { siteId: site(), level: "A2", topic: "FOOD", count: 1 }, owner());
    const next = (await claim())!;
    expect((next.payload.avoid as string[]).sort()).toEqual(drafts.prompts.map((p) => p.prompt).sort());
    await complete(next, { ai: true, prompts: [] });

    // Edit and approve; learners now get them, the ones they've done last.
    const [a, b] = drafts.prompts as [Item, Item];
    const edited = await h.gql(
      EDIT,
      { siteId: site(), id: b.id, prompt: "She / go / work / bus", answer: "She goes to work by bus.", topic: "WORK" },
      owner()
    );
    expect(edited.data?.updateSentencePrompt).toEqual({
      prompt: "She / go / work / bus",
      answer: "She goes to work by bus.",
      topic: "WORK",
    });
    const same = { siteId: site(), id: b.id, prompt: a.prompt, answer: a.answer, topic: "WORK" };
    expect(codeOf(await h.gql(EDIT, same, owner()))).toBe("CONFLICT");
    expect((await h.gql(STATUS, { siteId: site(), ids: [a.id, b.id], status: "APPROVED" }, owner())).data).toEqual({
      setSentencePromptStatus: 2,
    });
    const practice = (await h.gql(PRACTICE, { level: "A2", topic: "WORK" })).data?.newSentencePrompts as Item[];
    expect(practice.map((p) => p.id).sort()).toEqual([a.id, b.id].sort());
    expect(liveCalls).toBe(2);
    const unseen = (await h.gql(PRACTICE, { level: "A2", topic: "WORK", exclude: [a.id] })).data
      ?.newSentencePrompts as Item[];
    expect(unseen.map((p) => p.id)).toEqual([b.id]);
    // All done: they come round again.
    const again = (await h.gql(PRACTICE, { level: "A2", topic: "WORK", exclude: [a.id, b.id] })).data
      ?.newSentencePrompts as Item[];
    expect(again).toHaveLength(2);
    // Another topic has none: live.
    await h.gql(PRACTICE, { level: "A2", topic: "TRAVEL" });
    expect(liveCalls).toBe(3);
    // No topic: every topic mixed, so the Work ones come up; another level has none, so live.
    const mixed = (await h.gql(PRACTICE, { level: "A2" })).data?.newSentencePrompts as Item[];
    expect(mixed.map((p) => p.id).sort()).toEqual([a.id, b.id].sort());
    await h.gql(PRACTICE, { level: "B2" });
    expect(liveCalls).toBe(4);

    // Archived and rejected ones are gone for learners.
    await h.gql(STATUS, { siteId: site(), ids: [a.id], status: "ARCHIVED" }, owner());
    expect((await h.gql(DELETE, { siteId: site(), ids: [b.id] }, owner())).data).toEqual({ deleteSentencePrompts: 1 });
    await h.gql(PRACTICE, { level: "A2", topic: "WORK" });
    expect(liveCalls).toBe(5);
  });
});
