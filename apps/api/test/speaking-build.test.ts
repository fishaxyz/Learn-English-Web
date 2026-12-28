import { testDatabaseUrl } from "@english/database/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SpeakingAnswerAsk } from "../src/modules/writing/service";
import { codeOf, createHarness, type Harness } from "./helpers";

// Build your own answer (ADR 0042, update): a learner's ideas for an approved speaking question go to the writing
// service (Qwen3-4B there; a stand-in here) with the question's text, level and part; nothing is stored.

const IMPORT = `mutation($siteId: ID!, $questions: [SpeakingImportQuestionInput!]!) {
  importSpeakingQuestions(siteId: $siteId, level: B2, part: PART_2, questions: $questions) { added } }`;
const BANK = `query($siteId: ID!) { speakingBank(siteId: $siteId, status: DRAFT) { questions { id text } } }`;
const STATUS = `mutation($siteId: ID!, $id: ID!) { setSpeakingQuestionStatus(siteId: $siteId, id: $id, status: APPROVED) {
  status } }`;
const BUILD = `mutation($id: ID!, $ideas: [String!]!) { buildSpeakingAnswer(questionId: $id, ideas: $ideas) {
  answer fixes { from to why } tip } }`;

describe.skipIf(!testDatabaseUrl)("building a speaking answer from a learner's ideas", () => {
  let h: Harness;
  const asked: SpeakingAnswerAsk[] = [];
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
        chat: async () => ({ reply: "", correction: null }),
        sentencePrompts: async () => [],
        checkBuilt: async () => {
          throw new Error("unused");
        },
        speakingAnswer: async (ask) => {
          asked.push(ask);
          return {
            answer: "I work full time as a web developer.",
            fixes: [{ from: "developer website", to: "web developer", why: "word order" }],
            tip: "Give a reason.",
          };
        },
      },
    });
  }, 60_000);
  afterAll(async () => h?.drop());

  it("sends the ideas with the question's text, card, level and part, and returns the finished answer", async () => {
    const owner = { token: h.people.ownerA.token };
    const siteId = h.a.siteId;
    const sample = { natural: { text: "A.", note: "" }, academic: { text: "B.", note: "" } };
    await h.gql(
      IMPORT,
      {
        siteId,
        questions: [{ text: "Describe your job.", prompts: ["what it is", "and explain why"], samples: [sample] }],
      },
      owner
    );
    const id = ((await h.gql(BANK, { siteId }, owner)).data?.speakingBank as { questions: { id: string }[] })
      .questions[0]!.id;

    // Drafts aren't open to learners.
    expect(codeOf(await h.gql(BUILD, { id, ideas: ["I work"] }))).toBe("NOT_FOUND");
    await h.gql(STATUS, { siteId, id }, owner);

    const built = await h.gql(BUILD, { id, ideas: ["- I work full time as a developer website", "", "  "] });
    expect(built.data?.buildSpeakingAnswer).toEqual({
      answer: "I work full time as a web developer.",
      fixes: [{ from: "developer website", to: "web developer", why: "word order" }],
      tip: "Give a reason.",
    });
    expect(asked).toEqual([
      {
        question: "Describe your job.",
        prompts: ["what it is", "and explain why"],
        level: "B2",
        part: 2,
        ideas: ["I work full time as a developer website"],
      },
    ]);

    expect(codeOf(await h.gql(BUILD, { id, ideas: ["", " "] }))).toBe("VALIDATION_ERROR");
    expect(codeOf(await h.gql(BUILD, { id, ideas: ["x".repeat(301)] }))).toBe("VALIDATION_ERROR");
    expect(codeOf(await h.gql(BUILD, { id, ideas: Array.from({ length: 13 }, () => "idea") }))).toBe(
      "VALIDATION_ERROR"
    );
  });
});
