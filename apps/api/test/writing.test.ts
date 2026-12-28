import type { Database } from "@english/database";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { createRateLimiter } from "../src/modules/rate-limit";
import {
  createWritingService,
  type WritingCorrectionResult,
  type WritingHintsResult,
  type ChatAsk,
  type WritingService,
} from "../src/modules/writing/service";
import { testDeps } from "./deps";

// The Writing check (ADR 0026): the API checks the input, rate-limits and passes the writing service's answer on.

const MARKED: WritingCorrectionResult = {
  original: "He go home.",
  corrected: "He goes home.",
  isCorrect: false,
  issues: [
    {
      start: 3,
      end: 5,
      original: "go",
      suggestion: "goes",
      category: "GRAMMAR",
      label: "Subject-verb agreement",
      explanation: "With he, she or it, add -s.",
      fixStart: 3,
      fixEnd: 7,
    },
  ],
};
const HINTS: WritingHintsResult = {
  ideas: ["Which app?"],
  words: [{ text: "save time", translation: "tiết kiệm thời gian" }],
  structures: [{ pattern: "While ..., ...", example: "While it is fun, it is slow.", translation: "Tuy vui..." }],
  starter: { text: "I use...", translation: "Tôi dùng..." },
};

const CHECK = `mutation($text: String!) { checkWriting(text: $text) {
  original corrected isCorrect issues { start end original suggestion category label explanation fixStart fixEnd } } }`;
const REVIEW = `mutation($text: String!, $question: String) { reviewWriting(text: $text, question: $question) {
  comment relevance { verdict feedback } } }`;
const REWRITE = `mutation($text: String!, $question: String) { rewriteWriting(text: $text, question: $question) {
  natural { text note } academic { text note } } }`;
const ASK = `mutation($level: CefrLevel!) { newWritingQuestion(level: $level) }`;
const HINT = `mutation($question: String!, $level: CefrLevel!, $language: String) {
  writingHints(question: $question, level: $level, language: $language) {
    ideas words { text translation } structures { pattern example translation } starter { text translation } } }`;

type Reply = { data?: Record<string, unknown> | null; errors?: { message: string; extensions?: { code?: string } }[] };

function api(writing?: Partial<WritingService>) {
  const service: WritingService | undefined = writing
    ? {
        check: writing.check ?? (async () => MARKED),
        review: writing.review ?? (async () => ({ comment: "Nice!", relevance: null })),
        rewrite:
          writing.rewrite ?? (async () => ({ natural: { text: "n", note: "" }, academic: { text: "a", note: "" } })),
        question: writing.question ?? (async () => "Why?"),
        hints: writing.hints ?? (async () => HINTS),
        speakingAnswer:
          writing.speakingAnswer ?? (async () => ({ answer: "I work full time.", fixes: [], tip: "Add a reason." })),
        chat: writing.chat ?? (async () => ({ reply: "Nice! And you?", correction: null })),
        sentencePrompts:
          writing.sentencePrompts ?? (async () => [{ prompt: "I / go / work", answer: "I go to work." }]),
        checkBuilt: writing.checkBuilt ?? (async () => ({ isCorrect: false, missing: ["work"], correction: MARKED })),
      }
    : undefined;
  const yoga = createApp(testDeps({ db: {} as Database, rateLimiter: createRateLimiter(), writing: service }), {
    corsOrigins: [],
    graphiql: false,
    production: false,
  }).yoga;
  return async (query: string, variables: Record<string, unknown>): Promise<Reply> => {
    const res = await yoga.fetch("http://test/graphql", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query, variables }),
    });
    return (await res.json()) as Reply;
  };
}

const code = (r: Reply) => r.errors?.[0]?.extensions?.code;
const words = (n: number) => Array(n).fill("word").join(" ");

describe("checkWriting", () => {
  it("passes the tidied text to the service and its marks back", async () => {
    const seen: string[] = [];
    const run = api({
      check: async (text) => {
        seen.push(text);
        return MARKED;
      },
    });
    expect((await run(CHECK, { text: "  He   go home. " })).data?.checkWriting).toEqual(MARKED);
    expect(seen).toEqual(["He go home."]);
  });

  it("allows up to 300 words and refuses empty or longer text before calling the service", async () => {
    let calls = 0;
    const run = api({
      check: async () => {
        calls += 1;
        return MARKED;
      },
    });
    expect(code(await run(CHECK, { text: words(300) }))).toBeUndefined();
    expect(calls).toBe(1);
    const empty = await run(CHECK, { text: "   " });
    expect(empty.errors?.[0]?.message).toBe("Write something first.");
    expect((await run(CHECK, { text: words(301) })).errors?.[0]?.message).toBe("Write at most 300 words.");
    expect(calls).toBe(1);
  });

  it("limits how often one visitor may check", async () => {
    const run = api({});
    for (let i = 0; i < 30; i++) expect(code(await run(CHECK, { text: "He go home." }))).toBeUndefined();
    expect(code(await run(CHECK, { text: "He go home." }))).toBe("RATE_LIMITED");
  });

  it("says the check is unavailable when there's no writing service", async () => {
    const r = await api()(CHECK, { text: "He go home." });
    expect(code(r)).toBe("UNAVAILABLE");
    expect(r.errors?.[0]?.message).toMatch(/isn't available right now/);
  });
});

describe("reviewWriting and rewriteWriting", () => {
  it("pass the text and the tidied question on", async () => {
    const seen: [string, string, string | null][] = [];
    const run = api({
      review: async (text, question) => {
        seen.push(["review", text, question]);
        return { comment: "Good ideas!", relevance: { verdict: "PARTLY", feedback: "Say why." } };
      },
      rewrite: async (text, question) => {
        seen.push(["rewrite", text, question]);
        return { natural: { text: "N", note: "n" }, academic: { text: "A", note: "a" } };
      },
    });
    const reviewed = await run(REVIEW, { text: "I like summer.", question: "  Why   summer? " });
    expect(reviewed.data?.reviewWriting).toEqual({
      comment: "Good ideas!",
      relevance: { verdict: "PARTLY", feedback: "Say why." },
    });
    const rewritten = await run(REWRITE, { text: "I like summer." });
    expect(rewritten.data?.rewriteWriting).toEqual({
      natural: { text: "N", note: "n" },
      academic: { text: "A", note: "a" },
    });
    expect(seen).toEqual([
      ["review", "I like summer.", "Why summer?"],
      ["rewrite", "I like summer.", null],
    ]);
    expect(code(await run(REVIEW, { text: "Hi.", question: "q".repeat(301) }))).toBe("VALIDATION_ERROR");
  });
});

describe("newWritingQuestion and writingHints", () => {
  it("asks for a question at the level, one step in at the ends", async () => {
    const levels: string[] = [];
    const run = api({
      question: async (level) => {
        levels.push(level);
        return `A ${level} question?`;
      },
    });
    expect((await run(ASK, { level: "B2" })).data?.newWritingQuestion).toBe("A B2 question?");
    await run(ASK, { level: "A1" });
    await run(ASK, { level: "C2" });
    expect(levels).toEqual(["B2", "A2", "C1"]);
  });

  it("asks for translated hints in the learner's language, Vietnamese by default", async () => {
    const seen: [string, string, string][] = [];
    const run = api({
      hints: async (question, level, language) => {
        seen.push([question, level, language]);
        return HINTS;
      },
    });
    expect((await run(HINT, { question: "  Why? ", level: "C2" })).data?.writingHints).toEqual(HINTS);
    await run(HINT, { question: "Why?", level: "B1", language: "fr" });
    expect(seen).toEqual([
      ["Why?", "C1", "vi"],
      ["Why?", "B1", "fr"],
    ]);
    expect(code(await run(HINT, { question: "Why?", level: "B1", language: "xx" }))).toBe("VALIDATION_ERROR");
    expect(code(await run(HINT, { question: "  ", level: "B1" }))).toBe("VALIDATION_ERROR");
  });

  it("share a rate limit, and are unavailable without the service", async () => {
    const run = api({});
    for (let i = 0; i < 20; i++) expect(code(await run(ASK, { level: "B1" }))).toBeUndefined();
    expect(code(await run(HINT, { question: "Why?", level: "B1" }))).toBe("RATE_LIMITED");
    expect(code(await api()(ASK, { level: "B1" }))).toBe("UNAVAILABLE");
  });
});

const CHAT = `mutation($level: CefrLevel!, $topic: ChatTopic!, $history: [ChatMessageInput!]!, $message: String) {
  chatTurn(level: $level, topic: $topic, history: $history, message: $message) {
    reply correction { original corrected issues { start end original suggestion label } } } }`;

describe("chatTurn (ADR 0046)", () => {
  const corrected = {
    reply: "Oh nice! What did you watch?",
    correction: {
      original: "I go to the cinema yesterday",
      corrected: "I went to the cinema yesterday",
      issues: [{ ...MARKED.issues[0]!, start: 2, end: 4, original: "go", suggestion: "went", label: "Verb tense" }],
    },
  };

  it("passes the level, topic, last 10 messages and the tidied message on, and the reply and correction back", async () => {
    const seen: ChatAsk[] = [];
    const run = api({
      chat: async (ask) => {
        seen.push(ask);
        return corrected;
      },
    });
    const history = Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? "LEARNER" : "FRIEND", text: ` m${i}  ` }));
    const r = await run(CHAT, {
      level: "A2",
      topic: "FILMS_MUSIC",
      history,
      message: "  I go to the cinema   yesterday ",
    });
    expect(r.data?.chatTurn).toEqual({
      reply: corrected.reply,
      correction: {
        original: corrected.correction.original,
        corrected: corrected.correction.corrected,
        issues: [{ start: 2, end: 4, original: "go", suggestion: "went", label: "Verb tense" }],
      },
    });
    expect(seen[0]?.level).toBe("A2");
    expect(seen[0]?.topic).toBe("films-music");
    expect(seen[0]?.message).toBe("I go to the cinema yesterday");
    expect(seen[0]?.history).toHaveLength(10);
    expect(seen[0]?.history[0]).toEqual({ role: "friend", text: "m2" });
    expect(seen[0]?.history[1]).toEqual({ role: "learner", text: "m3" });
  });

  it("opens the chat without a message, and refuses empty or long messages before calling the service", async () => {
    const seen: ChatAsk[] = [];
    const run = api({
      chat: async (ask) => {
        seen.push(ask);
        return { reply: "Hi! How are you?", correction: null };
      },
    });
    const opened = await run(CHAT, { level: "B1", topic: "ANYTHING", history: [] });
    expect(opened.data?.chatTurn).toEqual({ reply: "Hi! How are you?", correction: null });
    expect(seen[0]?.message).toBeNull();
    expect((await run(CHAT, { level: "B1", topic: "ANYTHING", history: [], message: "  " })).errors?.[0]?.message).toBe(
      "Write a message first."
    );
    expect(code(await run(CHAT, { level: "B1", topic: "ANYTHING", history: [], message: words(61) }))).toBe(
      "VALIDATION_ERROR"
    );
    expect(seen).toHaveLength(1);
  });

  it("limits how often one visitor may chat, and says when the AI friend is down", async () => {
    const run = api({});
    const ask = { level: "B1", topic: "TRAVEL", history: [], message: "Hello" };
    for (let i = 0; i < 10; i++) expect(code(await run(CHAT, ask))).toBeUndefined();
    expect(code(await run(CHAT, ask))).toBe("RATE_LIMITED");
    expect(code(await api()(CHAT, ask))).toBe("UNAVAILABLE");
  });
});

const PROMPTS = `mutation($level: CefrLevel!, $topic: SentenceTopic!) {
  newSentencePrompts(level: $level, topic: $topic) { prompt answer } }`;
const BUILT = `mutation($prompt: String!, $sentence: String!) { checkBuiltSentence(prompt: $prompt, sentence: $sentence) {
  isCorrect missing correction { original corrected } } }`;

describe("build a sentence (ADR 0047)", () => {
  it("asks for prompts at the level and on the topic, and passes them back", async () => {
    const seen: string[][] = [];
    const run = api({
      sentencePrompts: async (level, topic) => {
        seen.push([level, topic]);
        return [{ prompt: "Who / greet / new hires?", answer: "Who greets the new hires?" }];
      },
    });
    const r = await run(PROMPTS, { level: "B1", topic: "DAILY_LIFE" });
    expect(r.data?.newSentencePrompts).toEqual([
      { prompt: "Who / greet / new hires?", answer: "Who greets the new hires?" },
    ]);
    expect(seen).toEqual([["B1", "daily-life"]]);
  });

  it("checks the tidied prompt and sentence, and refuses empty or long ones before calling the service", async () => {
    const seen: string[][] = [];
    const run = api({
      checkBuilt: async (prompt, sentence) => {
        seen.push([prompt, sentence]);
        return { isCorrect: true, missing: [], correction: { ...MARKED, isCorrect: true, issues: [] } };
      },
    });
    const r = await run(BUILT, { prompt: " I /  go / work ", sentence: "  I go to   work. " });
    expect(r.data?.checkBuiltSentence).toEqual({
      isCorrect: true,
      missing: [],
      correction: { original: MARKED.original, corrected: MARKED.corrected },
    });
    expect(seen).toEqual([["I / go / work", "I go to work."]]);
    expect((await run(BUILT, { prompt: "I / go", sentence: " " })).errors?.[0]?.message).toBe(
      "Write your sentence first."
    );
    expect(code(await run(BUILT, { prompt: "I / go", sentence: words(51) }))).toBe("VALIDATION_ERROR");
    expect(code(await run(BUILT, { prompt: "no slashes", sentence: "I go." }))).toBe("VALIDATION_ERROR");
    expect(seen).toHaveLength(1);
  });

  it("says when the writing service is down", async () => {
    expect(code(await api()(PROMPTS, { level: "B1", topic: "WORK" }))).toBe("UNAVAILABLE");
  });
});

describe("the writing service client", () => {
  const reply = (status: number, body: unknown) => async () =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const service = (status: number, body: unknown) =>
    createWritingService("http://w.test", { fetchImpl: reply(status, body) });
  const codeOf = async (p: Promise<unknown>) =>
    p.then(
      () => "ok",
      (e: { extensions?: { code?: string } }) => e.extensions?.code
    );

  it("returns well-formed answers", async () => {
    await expect(service(200, MARKED).check("x")).resolves.toEqual(MARKED);
    await expect(service(200, { question: "Why?" }).question("B1")).resolves.toBe("Why?");
    await expect(service(200, HINTS).hints("Why?", "B1", "vi")).resolves.toEqual(HINTS);
    const turn = { reply: "Hi!", correction: null };
    await expect(service(200, turn).chat({ level: "B1", topic: "food", history: [], message: null })).resolves.toEqual(
      turn
    );
    expect(
      await codeOf(service(200, { reply: "" }).chat({ level: "B1", topic: "food", history: [], message: "x" }))
    ).toBe("UNAVAILABLE");
  });

  it("turns refusals, outages and odd answers into errors learners understand", async () => {
    expect(await codeOf(service(400, {}).check("x"))).toBe("VALIDATION_ERROR");
    expect(await codeOf(service(503, {}).review("x", null))).toBe("UNAVAILABLE");
    expect(await codeOf(service(200, { odd: 1 }).rewrite("x", null))).toBe("UNAVAILABLE");
    expect(await codeOf(service(200, { question: "" }).question("B1"))).toBe("UNAVAILABLE");
    const down = async () => {
      throw new TypeError("fetch failed");
    };
    expect(await codeOf(createWritingService("http://w.test", { fetchImpl: down }).check("x"))).toBe("UNAVAILABLE");
  });
});
