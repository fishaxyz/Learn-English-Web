import { testDatabaseUrl } from "@english/database/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLocalAiService, type SwitcherStatus } from "../src/modules/local-ai/service";
import { codeOf, createHarness, type Harness } from "./helpers";

// Local AI models (ADR 0043): owners and admins see and switch the models on the Mac; the API only asks the
// switcher (a stand-in here) with the shared token.

const TOKEN = "t".repeat(40);
const FIELDS = `slots { id port model state since error external } models { id name downloaded downloading } memoryGb`;
const STATUS = `query($siteId: ID!) { localAi(siteId: $siteId) { ${FIELDS} } }`;
const SWITCH = `mutation($siteId: ID!, $slot: LocalAiSlotId!, $model: ID) {
  switchLocalModel(siteId: $siteId, slot: $slot, model: $model) { ${FIELDS} } }`;
const DOWNLOAD = `mutation($siteId: ID!, $model: ID!) { downloadLocalModel(siteId: $siteId, model: $model) { ${FIELDS} } }`;

const state = (): SwitcherStatus => ({
  slots: [
    { id: "main", port: 8400, model: "qwen3-14b", state: "ready", since: 1_800_000_000, error: null, external: false },
    { id: "small", port: 8401, model: null, state: "off", since: 1_800_000_000, error: null, external: false },
  ],
  models: [
    {
      id: "qwen3-14b",
      name: "Qwen3-14B",
      file: "Qwen3-14B-Q4_K_M.gguf",
      sizeGb: 9,
      memoryGb: 9.5,
      note: "",
      downloaded: true,
      downloading: null,
      downloadError: null,
    },
  ],
  memoryGb: 32,
  freeDiskGb: 11,
});

describe.skipIf(!testDatabaseUrl)("local AI models", () => {
  let h: Harness;
  const calls: { path: string; auth: string | null; body: unknown }[] = [];
  let answer: () => Response = () => Response.json(state());
  beforeAll(async () => {
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({
        path: new URL(url).pathname,
        auth: new Headers(init.headers).get("authorization"),
        body: init.body ? JSON.parse(String(init.body)) : undefined,
      });
      return answer();
    }) as typeof fetch;
    h = await createHarness({ localAi: createLocalAiService("http://switcher.test", TOKEN, { fetchImpl }) });
  }, 60_000);
  afterAll(async () => h?.drop());

  it("shows owners what runs where, asking the switcher with the token", async () => {
    const res = await h.gql(STATUS, { siteId: h.a.siteId }, { token: h.people.ownerA.token });
    expect(res.errors).toBeUndefined();
    const ai = res.data?.["localAi"] as { slots: { id: string; state: string; since: string }[] };
    expect(ai.slots.map((s) => [s.id, s.state])).toEqual([
      ["MAIN", "READY"],
      ["SMALL", "OFF"],
    ]);
    expect(ai.slots[0]?.since).toBe(new Date(1_800_000_000_000).toISOString());
    expect(calls.at(-1)).toEqual({ path: "/status", auth: `Bearer ${TOKEN}`, body: undefined });
  });

  it("switches a place to another model, or turns it off", async () => {
    await h.gql(SWITCH, { siteId: h.a.siteId, slot: "SMALL", model: "qwen3-4b" }, { token: h.people.ownerA.token });
    expect(calls.at(-1)).toMatchObject({ path: "/switch", body: { slot: "small", model: "qwen3-4b" } });
    await h.gql(SWITCH, { siteId: h.a.siteId, slot: "MAIN", model: null }, { token: h.people.ownerA.token });
    expect(calls.at(-1)).toMatchObject({ path: "/switch", body: { slot: "main", model: null } });
    await h.gql(DOWNLOAD, { siteId: h.a.siteId, model: "qwen3-4b" }, { token: h.people.ownerA.token });
    expect(calls.at(-1)).toMatchObject({ path: "/download", body: { model: "qwen3-4b" } });
  });

  it("is for owners and admins only", async () => {
    const before = calls.length;
    for (const who of [h.people.editorA, h.people.reviewerA, h.people.viewerA]) {
      const res = await h.gql(SWITCH, { siteId: h.a.siteId, slot: "MAIN", model: null }, { token: who.token });
      expect(codeOf(res)).toBe("FORBIDDEN");
    }
    // Not a member of the site: the same answer as a site that doesn't exist.
    const other = await h.gql(STATUS, { siteId: h.a.siteId }, { token: h.people.editorB.token });
    expect(codeOf(other)).toBe("NOT_FOUND");
    expect(codeOf(await h.gql(STATUS, { siteId: h.a.siteId }))).toBe("UNAUTHENTICATED");
    expect(calls.length).toBe(before);
  });

  it("says so when the switcher isn't running or refuses", async () => {
    answer = () => {
      throw new TypeError("fetch failed");
    };
    const down = await h.gql(STATUS, { siteId: h.a.siteId }, { token: h.people.ownerA.token });
    expect(codeOf(down)).toBe("UNAVAILABLE");
    expect(down.errors?.[0]?.message).toMatch(/pnpm ai/);
    answer = () => Response.json({ error: "Not enough disk space." }, { status: 409 });
    const full = await h.gql(DOWNLOAD, { siteId: h.a.siteId, model: "qwen3-4b" }, { token: h.people.ownerA.token });
    expect(codeOf(full)).toBe("VALIDATION_ERROR");
    expect(full.errors?.[0]?.message).toBe("Not enough disk space.");
    answer = () => Response.json(state());
  });
});
