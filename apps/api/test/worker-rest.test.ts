import { testDatabaseUrl } from "@english/database/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createWorkerRest, MAX_REST_MS } from "../src/modules/jobs/rest";
import { codeOf, createHarness, type Harness } from "./helpers";

// The worker rests its local AI between bursts so the computer can cool down (ADR 0028); the API keeps when it
// carries on, for the dashboard to show.

describe("the worker's rest", () => {
  it("is over once its time has passed, and never more than an hour ahead", () => {
    let now = 1_000_000;
    const rest = createWorkerRest(() => now);
    expect(rest.until()).toBeNull();
    rest.set(new Date(now + 300_000));
    expect(rest.until()?.getTime()).toBe(now + 300_000);
    now += 300_000;
    expect(rest.until()).toBeNull();
    rest.set(new Date(now + 10 * MAX_REST_MS));
    expect(rest.until()?.getTime()).toBe(now + MAX_REST_MS);
    rest.set(null);
    expect(rest.until()).toBeNull();
    rest.set(new Date(now - 1));
    expect(rest.until()).toBeNull();
  });
});

describe.skipIf(!testDatabaseUrl)("reporting a rest", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  }, 60_000);
  afterAll(async () => h?.drop());

  const REPORT = `mutation($until: DateTime) { reportWorkerRest(until: $until) }`;
  const BANK = `query($siteId: ID!) { writingBank(siteId: $siteId) { restingUntil } }`;
  const resting = async () =>
    (
      (await h.gql(BANK, { siteId: h.a.siteId }, { token: h.people.ownerA.token })).data?.writingBank as {
        restingUntil: string | null;
      }
    ).restingUntil;

  it("is the worker's to report, and admins see it in the Writing Bank", async () => {
    const until = new Date(Date.now() + 5 * 60_000).toISOString();
    expect(codeOf(await h.gql(REPORT, { until }, { token: h.people.ownerA.token }))).toBe("FORBIDDEN");
    expect(codeOf(await h.gql(REPORT, { until }))).toBe("FORBIDDEN");
    expect(await resting()).toBeNull();
    expect((await h.gql(REPORT, { until }, { worker: true })).data).toEqual({ reportWorkerRest: true });
    expect(await resting()).toBe(until);
    await h.gql(REPORT, { until: null }, { worker: true });
    expect(await resting()).toBeNull();
  });
});
