import type { Database } from "@english/database";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { createRateLimiter } from "../src/modules/rate-limit";
import { createWritingService, type WritingCheckResult, type WritingService } from "../src/modules/writing/service";
import { testDeps } from "./deps";

// The Writing check (ADR 0026): the API checks the input, rate-limits and passes the writing service's answer on.

const FREE: WritingCheckResult = {
  question: null,
  relevance: null,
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
    },
  ],
  natural: { text: "He's going home.", note: "n" },
  academic: { text: "He returns home.", note: "a" },
  comment: "Good try! Watch your verbs.",
};
const ANSWER: WritingCheckResult = {
  ...FREE,
  question: "Why do you like summer?",
  relevance: { verdict: "PARTLY", feedback: "Say why, too." },
};

const CHECK = `mutation($text: String!, $question: String) { checkWriting(text: $text, question: $question) {
  question relevance { verdict feedback }
  original corrected isCorrect issues { start end original suggestion category label explanation }
  natural { text note } academic { text note } comment } }`;
const ASK = `mutation($level: CefrLevel!) { newWritingQuestion(level: $level) }`;

type Reply = { data?: Record<string, unknown> | null; errors?: { message: string; extensions?: { code?: string } }[] };

function api(writing?: Partial<WritingService>) {
  const service: WritingService | undefined = writing
    ? {
        check: writing.check ?? (async () => FREE),
        question: writing.question ?? (async () => "Why?"),
        hints: writing.hints ?? (async () => ({ ideas: ["Who?"], words: ["because"], starter: "I think..." })),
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

describe("checkWriting", () => {
  it("passes free writing, tidied, to the service and its answer back", async () => {
    const seen: [string, string | null][] = [];
    const run = api({
      check: async (text, question) => {
        seen.push([text, question]);
        return FREE;
      },
    });
    const r = await run(CHECK, { text: "  He   go home. " });
    expect(seen).toEqual([["He go home.", null]]);
    expect(r.data?.checkWriting).toEqual(FREE);
  });

  it("passes an answer with its question, and lets it be longer", async () => {
    const seen: [string, string | null][] = [];
    const run = api({
      check: async (text, question) => {
        seen.push([text, question]);
        return ANSWER;
      },
    });
    const sixty = Array(60).fill("word").join(" ");
    const r = await run(CHECK, { text: sixty, question: " Why do you   like summer? " });
    expect(seen).toEqual([[sixty, "Why do you like summer?"]]);
    expect(r.data?.checkWriting).toEqual(ANSWER);
    expect(code(await run(CHECK, { text: sixty }))).toBe("VALIDATION_ERROR"); // free writing: 40 words
  });

  it("refuses empty and over-long writing before calling the service", async () => {
    let calls = 0;
    const run = api({
      check: async () => {
        calls += 1;
        return FREE;
      },
    });
    const empty = await run(CHECK, { text: "   " });
    expect(code(empty)).toBe("VALIDATION_ERROR");
    expect(empty.errors?.[0]?.message).toBe("Write something first.");
    expect((await run(CHECK, { text: Array(41).fill("word").join(" ") })).errors?.[0]?.message).toBe(
      "Write one sentence of at most 40 words."
    );
    expect((await run(CHECK, { text: Array(81).fill("word").join(" "), question: "Why?" })).errors?.[0]?.message).toBe(
      "Write at most 80 words."
    );
    expect(code(await run(CHECK, { text: "Hi.", question: "q".repeat(301) }))).toBe("VALIDATION_ERROR");
    expect(calls).toBe(0);
  });

  it("limits how often one visitor may check", async () => {
    const run = api({});
    for (let i = 0; i < 10; i++) expect(code(await run(CHECK, { text: "He go home." }))).toBeUndefined();
    expect(code(await run(CHECK, { text: "He go home." }))).toBe("RATE_LIMITED");
  });

  it("says the check is unavailable when there's no writing service", async () => {
    const r = await api()(CHECK, { text: "He go home." });
    expect(code(r)).toBe("UNAVAILABLE");
    expect(r.errors?.[0]?.message).toMatch(/isn't available right now/);
  });
});

describe("newWritingQuestion", () => {
  it("asks the service for a question at the level, one step in at the ends", async () => {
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

  it("is rate-limited and unavailable without the service", async () => {
    const run = api({});
    for (let i = 0; i < 20; i++) expect(code(await run(ASK, { level: "B1" }))).toBeUndefined();
    expect(code(await run(ASK, { level: "B1" }))).toBe("RATE_LIMITED");
    expect(code(await api()(ASK, { level: "B1" }))).toBe("UNAVAILABLE");
  });
});

describe("writingHints", () => {
  const HINTS = `mutation($question: String!, $level: CefrLevel!) {
    writingHints(question: $question, level: $level) { ideas words starter } }`;

  it("asks the service for hints on the tidied question at the level", async () => {
    const seen: [string, string][] = [];
    const run = api({
      hints: async (question, level) => {
        seen.push([question, level]);
        return { ideas: ["Which app?"], words: ["save time"], starter: "I use..." };
      },
    });
    const r = await run(HINTS, { question: "  Why   do you like it? ", level: "C2" });
    expect(seen).toEqual([["Why do you like it?", "C1"]]);
    expect(r.data?.writingHints).toEqual({ ideas: ["Which app?"], words: ["save time"], starter: "I use..." });
  });

  it("needs a question, and is unavailable without the service", async () => {
    expect(code(await api({})(HINTS, { question: "  ", level: "B1" }))).toBe("VALIDATION_ERROR");
    expect(code(await api()(HINTS, { question: "Why?", level: "B1" }))).toBe("UNAVAILABLE");
  });
});

describe("the writing service client", () => {
  const reply = (status: number, body: unknown) => async () =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const codeOf = async (p: Promise<unknown>) =>
    p.then(
      () => "ok",
      (e: { extensions?: { code?: string } }) => e.extensions?.code
    );

  it("returns well-formed answers and questions", async () => {
    await expect(
      createWritingService("http://w.test", { fetchImpl: reply(200, ANSWER) }).check("x", "q")
    ).resolves.toEqual(ANSWER);
    await expect(
      createWritingService("http://w.test", { fetchImpl: reply(200, { question: "Why?" }) }).question("B1")
    ).resolves.toBe("Why?");
  });

  it("turns refusals, outages and odd answers into errors learners understand", async () => {
    const service = (status: number, body: unknown) =>
      createWritingService("http://w.test", { fetchImpl: reply(status, body) });
    expect(await codeOf(service(400, {}).check("x", null))).toBe("VALIDATION_ERROR");
    expect(await codeOf(service(503, {}).check("x", null))).toBe("UNAVAILABLE");
    expect(await codeOf(service(200, { odd: 1 }).check("x", null))).toBe("UNAVAILABLE");
    expect(await codeOf(service(200, { question: "" }).question("B1"))).toBe("UNAVAILABLE");
    const down = async () => {
      throw new TypeError("fetch failed");
    };
    expect(await codeOf(createWritingService("http://w.test", { fetchImpl: down }).check("x", null))).toBe(
      "UNAVAILABLE"
    );
  });
});
