import type { Database } from "@english/database";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { createRateLimiter } from "../src/modules/rate-limit";
import { createWritingChecker, type SentenceCheckResult, type WritingChecker } from "../src/modules/writing/service";
import { testDeps } from "./deps";

// The Writing check (ADR 0026): the API checks the input, rate-limits and passes the writing service's answer on.

const ANSWER: SentenceCheckResult = {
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
};

const QUERY = `mutation($text: String!) { checkSentence(text: $text) {
  original corrected isCorrect issues { start end original suggestion category label explanation }
  natural { text note } academic { text note } } }`;

function api(writing?: WritingChecker) {
  const yoga = createApp(testDeps({ db: {} as Database, rateLimiter: createRateLimiter(), writing }), {
    corsOrigins: [],
    graphiql: false,
    production: false,
  }).yoga;
  return async (text: string) => {
    const res = await yoga.fetch("http://test/graphql", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: QUERY, variables: { text } }),
    });
    return (await res.json()) as {
      data?: { checkSentence: SentenceCheckResult } | null;
      errors?: { message: string; extensions?: { code?: string } }[];
    };
  };
}

const code = (r: Awaited<ReturnType<ReturnType<typeof api>>>) => r.errors?.[0]?.extensions?.code;

describe("checkSentence", () => {
  it("passes the tidied sentence to the checker and its answer back", async () => {
    const seen: string[] = [];
    const check = api(async (text) => {
      seen.push(text);
      return ANSWER;
    });
    const r = await check("  He   go home. ");
    expect(seen).toEqual(["He go home."]);
    expect(r.data?.checkSentence).toEqual(ANSWER);
  });

  it("refuses empty and over-long sentences before calling the checker", async () => {
    let calls = 0;
    const check = api(async () => {
      calls += 1;
      return ANSWER;
    });
    const empty = await check("   ");
    expect(code(empty)).toBe("VALIDATION_ERROR");
    expect(empty.errors?.[0]?.message).toBe("Write a sentence first.");
    expect(code(await check(Array(41).fill("word").join(" ")))).toBe("VALIDATION_ERROR");
    expect(calls).toBe(0);
  });

  it("limits how often one visitor may check", async () => {
    const check = api(async () => ANSWER);
    for (let i = 0; i < 10; i++) expect(code(await check("He go home."))).toBeUndefined();
    expect(code(await check("He go home."))).toBe("RATE_LIMITED");
  });

  it("says the check is unavailable when there's no writing service", async () => {
    const r = await api()("He go home.");
    expect(code(r)).toBe("UNAVAILABLE");
    expect(r.errors?.[0]?.message).toMatch(/isn't available right now/);
  });
});

describe("the writing service client", () => {
  const reply = (status: number, body: unknown) => async () =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  it("returns a well-formed answer", async () => {
    const check = createWritingChecker("http://writing.test", { fetchImpl: reply(200, ANSWER) });
    await expect(check("He go home.")).resolves.toEqual(ANSWER);
  });

  it("turns refusals, outages and odd answers into errors learners understand", async () => {
    const codeOf = async (p: Promise<unknown>) =>
      p.then(
        () => "ok",
        (e: { extensions?: { code?: string } }) => e.extensions?.code
      );
    expect(await codeOf(createWritingChecker("http://w.test", { fetchImpl: reply(400, {}) })("x"))).toBe(
      "VALIDATION_ERROR"
    );
    expect(await codeOf(createWritingChecker("http://w.test", { fetchImpl: reply(503, {}) })("x"))).toBe("UNAVAILABLE");
    expect(await codeOf(createWritingChecker("http://w.test", { fetchImpl: reply(200, { odd: 1 }) })("x"))).toBe(
      "UNAVAILABLE"
    );
    const down = async () => {
      throw new TypeError("fetch failed");
    };
    expect(await codeOf(createWritingChecker("http://w.test", { fetchImpl: down })("x"))).toBe("UNAVAILABLE");
  });
});
