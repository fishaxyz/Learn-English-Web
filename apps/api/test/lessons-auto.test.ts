import { testDatabaseUrl } from "@english/database/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { slugify } from "../src/modules/lessons/auto";
import { codeOf, createHarness, type Harness } from "./helpers";

// Auto Create Lesson (ADR 0029): the draft is made at once, the worker (this test) sends back the written passage,
// and the lesson's usual helpers start on it. No language model is called.

const CREATE = `mutation($input: AutoLessonInput!) { autoCreateLesson(input: $input) }`;
const AGAIN = `mutation($loc: ID!) { autoWriteLessonAgain(localizationId: $loc) }`;
const LESSON = `query($id: ID!) { editorialResource(id: $id) { localizations { id slug
  draft { title summary cefrLevel body autoWrite lockVersion } } } }`;
const CLAIM = `mutation($types: [String!]!) { claimJob(types: $types) { id type payload claimToken } }`;
const COMPLETE = `mutation($job: ID!, $token: String!, $result: JobPayload!) { completeJob(jobId: $job, claimToken: $token, result: $result) }`;
const FAIL = `mutation($job: ID!, $token: String!) { failJob(jobId: $job, claimToken: $token, error: "model down", retryable: false) }`;
const UPDATE = `mutation($input: UpdateDraftInput!) { updateDraft(input: $input) { id } }`;

type Job = { id: string; type: string; claimToken: string; payload: Record<string, unknown> };
type Lesson = {
  localizations: {
    id: string;
    slug: string;
    draft: {
      title: string;
      summary: string | null;
      cefrLevel: string;
      body: { content: { attrs: { id: string }; content: { text: string }[] }[] };
      autoWrite: string;
      lockVersion: number;
    };
  }[];
};

const P1 =
  "Honeybees find their way home using the position of the sun, even when clouds hide most of the sky above them.";
const P2 = "Scientists have shown that bees also remember landmarks such as trees, rivers and the edges of fields.";

describe("slugify", () => {
  it("makes web addresses like the New lesson page", () => {
    expect(slugify("  How Bees Find Their Way!  ")).toBe("how-bees-find-their-way");
    expect(slugify("Café culture: été")).toBe("cafe-culture-ete");
  });
});

describe.skipIf(!testDatabaseUrl)("Auto Create Lesson", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  }, 60_000);
  afterAll(async () => h?.drop());

  const owner = () => ({ token: h.people.ownerA.token });
  const input = (more: Record<string, unknown> = {}) => ({
    siteId: h.a.siteId,
    topic: "bees",
    level: "B2",
    words: 400,
    examStyle: true,
    ...more,
  });
  const lesson = async (id: string) =>
    ((await h.gql(LESSON, { id }, owner())).data?.editorialResource as Lesson).localizations[0]!;
  const claim = async (type: string) =>
    (await h.gql(CLAIM, { types: [type] }, { worker: true })).data?.claimJob as Job | null;
  const complete = (job: Job, result: unknown) =>
    h.gql(COMPLETE, { job: job.id, token: job.claimToken, result }, { worker: true });

  it("is for owners and admins, and checks what it's asked", async () => {
    for (const person of [h.people.editorA, h.people.reviewerA]) {
      expect(codeOf(await h.gql(CREATE, { input: input() }, { token: person.token }))).toBe("FORBIDDEN");
    }
    expect(codeOf(await h.gql(CREATE, { input: input({ level: "A1" }) }, owner()))).toBe("VALIDATION_ERROR");
    expect(codeOf(await h.gql(CREATE, { input: input({ words: 500 }) }, owner()))).toBe("VALIDATION_ERROR");
    const exam = await h.gql(CREATE, { input: input({ topic: "IELTS reading test 5" }) }, owner());
    expect(exam.errors?.[0]?.message).toMatch(/no real exam names/);
  });

  it("makes the draft at once, writes it in the background, then starts the lesson's helpers", async () => {
    const created = await h.gql(CREATE, { input: input() }, owner());
    expect(created.errors).toBeUndefined();
    const id = created.data?.autoCreateLesson as string;
    let l = await lesson(id);
    expect(l.draft.title).toBe("✨ AI is writing: bees");
    expect(l.draft.cefrLevel).toBe("B2");
    expect(l.draft.autoWrite).toBe("WORKING");
    expect(l.slug).toMatch(/^ai-bees-[a-z0-9]+$/);

    const job = (await claim("lessons.write"))!;
    expect(job.payload).toMatchObject({ topic: "bees", level: "B2", words: 400, examStyle: true });
    expect(job.payload.avoid).not.toContain("✨ AI is writing: bees");
    const done = await complete(job, {
      ai: true,
      title: "How Bees Find Their Way",
      summary: "How honeybees use the sun and landmarks.",
      paragraphs: [P1, "  ", P2, "This passage is like an IELTS Academic reading test."],
    });
    expect(done.errors).toBeUndefined();

    l = await lesson(id);
    expect(l.draft.title).toBe("How Bees Find Their Way");
    expect(l.draft.summary).toBe("How honeybees use the sun and landmarks.");
    // Empty paragraphs and ones naming a real exam are left out.
    expect(l.draft.body.content.map((b) => [b.attrs.id, b.content[0]!.text])).toEqual([
      ["para-1", P1],
      ["para-2", P2],
    ]);
    expect(l.draft.autoWrite).toBe("DONE");
    expect(l.slug).toBe("how-bees-find-their-way");

    // The usual helpers, as drafts to check: questions and vocabulary. The translation and grammar wait for the
    // Publish step (ADR 0033).
    for (const type of ["questions.suggest", "vocab.suggest"]) {
      const helper = await claim(type);
      expect(helper?.payload).toMatchObject({ revisionId: expect.any(String) });
    }
    expect(await claim("translations.translate")).toBeNull();
    expect(await claim("analysis.draft")).toBeNull();
    expect(await claim("tts.generate")).toBeNull(); // the voice-over stays manual

    // A second lesson with the same title gets the next free address.
    const again = (await h.gql(CREATE, { input: input() }, owner())).data?.autoCreateLesson as string;
    await complete((await claim("lessons.write"))!, {
      ai: true,
      title: "How Bees Find Their Way",
      summary: "",
      paragraphs: [P1, P2],
    });
    expect((await lesson(again)).slug).toBe("how-bees-find-their-way-2");
  });

  it("keeps an editor's script, and can try again after a failure", async () => {
    // Someone typed a script before the AI finished: theirs stays.
    const id = (await h.gql(CREATE, { input: input({ topic: "rivers" }) }, owner())).data?.autoCreateLesson as string;
    const l = await lesson(id);
    const mine = {
      type: "doc",
      content: [{ type: "paragraph", attrs: { id: "mine-1" }, content: [{ type: "text", text: "My own text." }] }],
    };
    await h.gql(UPDATE, { input: { localizationId: l.id, lockVersion: l.draft.lockVersion, body: mine } }, owner());
    await complete((await claim("lessons.write"))!, { ai: true, title: "Rivers", summary: "", paragraphs: [P1, P2] });
    expect((await lesson(id)).draft.body.content[0]!.content[0]!.text).toBe("My own text.");
    expect(codeOf(await h.gql(AGAIN, { loc: l.id }, owner()))).toBe("CONFLICT"); // it has a script

    // The model was down: it failed, and the admin tries again.
    const other = (await h.gql(CREATE, { input: input({ topic: "tea" }) }, owner())).data?.autoCreateLesson as string;
    const failing = (await claim("lessons.write"))!;
    await h.gql(FAIL, { job: failing.id, token: failing.claimToken }, { worker: true });
    const o = await lesson(other);
    expect(o.draft.autoWrite).toBe("FAILED");
    expect(codeOf(await h.gql(AGAIN, { loc: o.id }, { token: h.people.editorA.token }))).toBe("FORBIDDEN");
    expect((await h.gql(AGAIN, { loc: o.id }, owner())).data).toEqual({ autoWriteLessonAgain: true });
    expect((await lesson(other)).draft.autoWrite).toBe("WORKING");
    expect(codeOf(await h.gql(AGAIN, { loc: o.id }, owner()))).toBe("CONFLICT"); // already writing
    expect((await claim("lessons.write"))!.payload).toMatchObject({ topic: "tea" });
  });
});
