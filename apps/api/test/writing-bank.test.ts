import { testDatabaseUrl } from "@english/database/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { normalize } from "../src/modules/writing/bank";
import { similarity } from "../src/modules/writing/similar";
import { codeOf, createHarness, type Harness } from "./helpers";

// The writing bank (ADR 0027): an admin asks for questions, the worker (this test) sends them back, the admin
// approves them and adds hints and sample answers; learners get approved ones only. No language model is called.

const BANK = `query($siteId: ID!, $level: CefrLevel, $status: WritingQuestionStatus) {
  writingBank(siteId: $siteId, level: $level, status: $status) {
    state counts { level status count } questions { id level text topic status hintLocales samplesStatus } } }`;
const ONE = `query($siteId: ID!, $id: ID!) { writingBankQuestion(siteId: $siteId, id: $id) {
  id text status hints { locale state status hints { ideas starter { text } } } samplesState samplesStatus
  samples { natural { text } academic { text } } } }`;
const GENERATE = `mutation($siteId: ID!, $level: CefrLevel!, $count: Int!, $topic: String, $auto: WritingBankAutoInput) {
  generateWritingQuestions(siteId: $siteId, level: $level, count: $count, topic: $topic, auto: $auto) }`;
const FLAGS = `query($siteId: ID!, $level: CefrLevel) { writingBank(siteId: $siteId, level: $level) {
  questions { id text auto { hintLocales samples approve } similarTo { id text status similarity } } } }`;
const EDIT = `mutation($siteId: ID!, $id: ID!, $text: String!, $topic: String) {
  updateWritingQuestion(siteId: $siteId, id: $id, text: $text, topic: $topic) { id text } }`;
const STATUS = `mutation($siteId: ID!, $id: ID!, $status: WritingQuestionStatus!) {
  setWritingQuestionStatus(siteId: $siteId, id: $id, status: $status) { status } }`;
const DELETE = `mutation($siteId: ID!, $id: ID!) { deleteWritingQuestion(siteId: $siteId, id: $id) }`;
const HINTS = `mutation($siteId: ID!, $id: ID!, $locale: String!) { generateWritingHints(siteId: $siteId, id: $id, locale: $locale) }`;
const APPROVE_HINTS = `mutation($siteId: ID!, $id: ID!, $locale: String!, $hints: WritingHintsInput!) {
  approveWritingHints(siteId: $siteId, id: $id, locale: $locale, hints: $hints) { id } }`;
const SAMPLES = `mutation($siteId: ID!, $id: ID!) { generateWritingSamples(siteId: $siteId, id: $id) }`;
const APPROVE_SAMPLES = `mutation($siteId: ID!, $id: ID!, $samples: WritingSamplesInput!) {
  approveWritingSamples(siteId: $siteId, id: $id, samples: $samples) { samplesStatus } }`;
const CLAIM = `mutation($types: [String!]!) { claimJob(types: $types) { id payload claimToken } }`;
const COMPLETE = `mutation($job: ID!, $token: String!, $result: JobPayload!) { completeJob(jobId: $job, claimToken: $token, result: $result) }`;
const RANDOM = `query($level: CefrLevel!, $language: String, $exclude: [ID!]) {
  randomWritingQuestion(level: $level, language: $language, exclude: $exclude) {
    id text hints { ideas starter { text translation } } samples { natural { text note } academic { text } } } }`;
const BY_ID = `query($id: ID!, $language: String) { writingQuestion(id: $id, language: $language) { id text } }`;
const BY_ID_FULL = `query($id: ID!, $language: String) { writingQuestion(id: $id, language: $language) {
  hints { ideas } samples { natural { text } } } }`;
const LIST = `query($level: CefrLevel!) { writingQuestions(level: $level) { id text topic } }`;

type Item = { id: string; level: string; text: string; topic: string | null; status: string; hintLocales: string[] };
type Job = { id: string; claimToken: string; payload: Record<string, unknown> };

const HINTS_RESULT = {
  ideas: ["What do you eat?", "When?", "Why?"],
  words: [{ text: "a hearty breakfast", translation: "un petit-déjeuner copieux" }],
  structures: [{ pattern: "What I like most is ...", example: "What I like most is toast.", translation: "Ce que..." }],
  starter: { text: "Every morning, I...", translation: "Chaque matin, je..." },
};

describe("normalize", () => {
  it("treats case, spaces and end punctuation as the same question", () => {
    expect(normalize("  What's   YOUR favourite food? ")).toBe(normalize("what's your favourite food"));
  });
});

describe("similar questions", () => {
  // Reviewed pairs (ADR 0027): rewordings are flagged, different questions with the same frame aren't.
  it.each([
    ["Why do people like travelling?", "Why do people enjoy travelling?"],
    ["What do you usually eat for breakfast?", "What do you normally eat for breakfast?"],
    ["Should governments tax sugary drinks? Discuss.", "Should the government put a tax on sugary drinks?"],
    [
      "Is it better to live in a city or in the country? Why?",
      "Is it better to live in the city or the countryside? Why?",
    ],
    ["How has technology changed how we study?", "How has technology changed the way people study?"],
  ])("flags %j and %j", (a, b) => {
    expect(similarity(a, b)).toBeGreaterThanOrEqual(0.6);
  });
  it.each([
    ["What do you usually eat for breakfast?", "What do you usually do at the weekend?"],
    ["Why do people like travelling?", "Why do people like living in big cities?"],
    ["What is your favourite season, and why?", "What is your favourite film, and why?"],
    ["What did you do last weekend?", "What will you do next weekend?"],
    ["Why?", "Why?!"],
  ])("keeps %j and %j apart", (a, b) => {
    expect(similarity(a, b)).toBeNull();
  });
});

describe.skipIf(!testDatabaseUrl)("the writing bank", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  }, 60_000);
  afterAll(async () => h?.drop());

  const owner = () => ({ token: h.people.ownerA.token });
  const site = () => h.a.siteId;
  const bank = async (vars: Record<string, unknown> = {}) =>
    (await h.gql(BANK, { siteId: site(), ...vars }, owner())).data?.writingBank as {
      state: string;
      counts: { level: string; status: string; count: number }[];
      questions: Item[];
    };
  const claim = async (type: string) =>
    (await h.gql(CLAIM, { types: [type] }, { worker: true })).data?.claimJob as Job | null;
  const complete = (job: Job, result: unknown) =>
    h.gql(COMPLETE, { job: job.id, token: job.claimToken, result }, { worker: true });
  const one = async (id: string) =>
    (await h.gql(ONE, { siteId: site(), id }, owner())).data?.writingBankQuestion as {
      text: string;
      status: string;
      hints: { locale: string; state: string; status: string | null; hints: { ideas: string[] } | null }[];
      samplesState: string;
      samplesStatus: string | null;
      samples: { natural: { text: string } } | null;
    };

  it("is for owners and admins only", async () => {
    for (const person of [h.people.editorA, h.people.reviewerA, h.people.viewerA]) {
      expect(codeOf(await h.gql(BANK, { siteId: site() }, { token: person.token }))).toBe("FORBIDDEN");
      const asked = await h.gql(GENERATE, { siteId: site(), level: "B1", count: 2 }, { token: person.token });
      expect(codeOf(asked)).toBe("FORBIDDEN");
    }
    expect(codeOf(await h.gql(BANK, { siteId: site() }, { token: h.people.editorB.token }))).toBe("NOT_FOUND");
    const admin = await h.editor(site(), "ADMIN");
    expect(codeOf(await h.gql(BANK, { siteId: site() }, { token: admin.token }))).toBeUndefined();
    expect(codeOf(await h.gql(BANK, { siteId: site() }))).toBe("UNAUTHENTICATED");
  });

  it("makes drafts in the background, skipping repeats, and learners only get approved questions", async () => {
    expect((await bank()).state).toBe("IDLE");
    expect(codeOf(await h.gql(GENERATE, { siteId: site(), level: "A1", count: 2 }, owner()))).toBe("VALIDATION_ERROR");
    expect(codeOf(await h.gql(GENERATE, { siteId: site(), level: "B1", count: 11 }, owner()))).toBe("VALIDATION_ERROR");
    const asked = await h.gql(GENERATE, { siteId: site(), level: "B1", count: 3, topic: " travel " }, owner());
    expect(asked.data).toEqual({ generateWritingQuestions: true });
    expect((await bank()).state).toBe("WORKING");
    expect(codeOf(await h.gql(GENERATE, { siteId: site(), level: "B2", count: 1 }, owner()))).toBe("CONFLICT");

    const job = (await claim("writing.questions"))!;
    expect(job.payload).toEqual({ level: "B1", count: 3, topic: "travel", avoid: [], auto: null });
    const done = await complete(job, {
      ai: true,
      questions: [
        "Why do people like travelling?",
        "why do people like  travelling", // the same question
        "   ",
        "What is the best trip you have taken?",
      ],
    });
    expect(done.errors).toBeUndefined();

    let b = await bank();
    expect(b.state).toBe("DONE");
    expect(b.questions.map((q) => [q.text, q.status, q.topic])).toEqual(
      expect.arrayContaining([
        ["Why do people like travelling?", "DRAFT", "travel"],
        ["What is the best trip you have taken?", "DRAFT", "travel"],
      ])
    );
    expect(b.questions).toHaveLength(2);
    expect(b.counts).toEqual([{ level: "B1", status: "DRAFT", count: 2 }]);

    // Drafts stay with admins.
    const draft = b.questions[0]!;
    expect((await h.gql(RANDOM, { level: "B1" })).data?.randomWritingQuestion).toBeNull();
    expect((await h.gql(BY_ID, { id: draft.id })).data?.writingQuestion).toBeNull();
    expect((await h.gql(LIST, { level: "B1" })).data?.writingQuestions).toEqual([]);

    // The next batch for the level is told what the bank already has.
    await h.gql(GENERATE, { siteId: site(), level: "B1", count: 1 }, owner());
    const next = (await claim("writing.questions"))!;
    expect((next.payload.avoid as string[]).sort()).toEqual(b.questions.map((q) => q.text).sort());
    await complete(next, { ai: true, questions: ["WHY DO PEOPLE LIKE TRAVELLING"] }); // already there
    expect((await bank()).questions).toHaveLength(2);

    // Approve both: learners get one at random, avoiding those they've seen while there are others.
    for (const q of b.questions) await h.gql(STATUS, { siteId: site(), id: q.id, status: "APPROVED" }, owner());
    b = await bank({ status: "APPROVED" });
    expect(b.questions).toHaveLength(2);
    const [first, second] = b.questions as [Item, Item];
    const picked = (await h.gql(RANDOM, { level: "B1", exclude: [first.id, "not-an-id"] })).data
      ?.randomWritingQuestion as { id: string; hints: unknown; samples: unknown };
    expect(picked).toMatchObject({ id: second.id, hints: null, samples: null });
    const all = (await h.gql(RANDOM, { level: "B1", exclude: [first.id, second.id] })).data?.randomWritingQuestion;
    expect(all).not.toBeNull(); // seen them all: one again rather than none
    expect((await h.gql(RANDOM, { level: "B2" })).data?.randomWritingQuestion).toBeNull();
    expect(((await h.gql(LIST, { level: "B1" })).data?.writingQuestions as unknown[]).length).toBe(2);
    expect((await h.gql(BY_ID, { id: first.id })).data?.writingQuestion).toEqual({ id: first.id, text: first.text });
    // Another site sees none of it.
    expect((await h.gql(RANDOM, { level: "B1" }, { site: "b.test" })).data?.randomWritingQuestion).toBeNull();

    // Archived questions go away from learners.
    await h.gql(STATUS, { siteId: site(), id: first.id, status: "ARCHIVED" }, owner());
    expect((await h.gql(BY_ID, { id: first.id })).data?.writingQuestion).toBeNull();
  });

  it("adds hints and sample answers to approved questions, and learners get them once approved", async () => {
    const created = await h.gql(GENERATE, { siteId: site(), level: "A2", count: 1 }, owner());
    expect(created.errors).toBeUndefined();
    await complete((await claim("writing.questions"))!, { ai: true, questions: ["What do you eat for breakfast?"] });
    const q = (await bank({ level: "A2" })).questions[0]!;

    // Only once the question is approved.
    expect(codeOf(await h.gql(HINTS, { siteId: site(), id: q.id, locale: "fr" }, owner()))).toBe("CONFLICT");
    expect(codeOf(await h.gql(SAMPLES, { siteId: site(), id: q.id }, owner()))).toBe("CONFLICT");
    await h.gql(STATUS, { siteId: site(), id: q.id, status: "APPROVED" }, owner());
    expect(codeOf(await h.gql(HINTS, { siteId: site(), id: q.id, locale: "es" }, owner()))).toBe("VALIDATION_ERROR");

    // Hints, one language at a time.
    expect((await h.gql(HINTS, { siteId: site(), id: q.id, locale: "fr" }, owner())).data).toEqual({
      generateWritingHints: true,
    });
    expect((await one(q.id)).hints.map((x) => [x.locale, x.state, x.status])).toEqual([
      ["vi", "IDLE", null],
      ["fr", "WORKING", null],
      ["de", "IDLE", null],
    ]);
    expect(codeOf(await h.gql(HINTS, { siteId: site(), id: q.id, locale: "fr" }, owner()))).toBe("CONFLICT");
    const hintJob = (await claim("writing.hints"))!;
    expect(hintJob.payload).toEqual({ questionId: q.id, question: q.text, level: "A2", locale: "fr", approve: false });
    expect((await complete(hintJob, { odd: true })).errors?.[0]?.extensions?.code).toBe("VALIDATION_ERROR");
    expect((await complete(hintJob, HINTS_RESULT)).errors).toBeUndefined();
    const fr = (await one(q.id)).hints[1]!;
    expect([fr.state, fr.status, fr.hints?.ideas]).toEqual(["DONE", "DRAFT", HINTS_RESULT.ideas]);
    const learner = async (language: string) =>
      (await h.gql(RANDOM, { level: "A2", language })).data?.randomWritingQuestion as {
        hints: { ideas: string[]; starter: { text: string } } | null;
        samples: { natural: { text: string; note: string } } | null;
      };
    expect((await learner("fr")).hints).toBeNull(); // a draft

    // Approved with the admin's edits (empty rows dropped); then learners reading in French get them.
    const edited = {
      ...HINTS_RESULT,
      ideas: ["  What do you   eat? ", "", "Why?"],
      words: [...HINTS_RESULT.words, { text: "", translation: "" }],
    };
    expect(
      codeOf(
        await h.gql(APPROVE_HINTS, { siteId: site(), id: q.id, locale: "fr", hints: { ...edited, ideas: [] } }, owner())
      )
    ).toBe("VALIDATION_ERROR");
    const approved = await h.gql(APPROVE_HINTS, { siteId: site(), id: q.id, locale: "fr", hints: edited }, owner());
    expect(approved.errors).toBeUndefined();
    expect((await learner("fr")).hints).toMatchObject({ ideas: ["What do you eat?", "Why?"] });
    expect((await learner("vi")).hints).toBeNull(); // no Vietnamese hints yet: the website makes them live
    expect((await bank({ level: "A2" })).questions[0]!.hintLocales).toEqual(["fr"]);

    // Sample answers.
    await h.gql(SAMPLES, { siteId: site(), id: q.id }, owner());
    const sampleJob = (await claim("writing.samples"))!;
    expect(sampleJob.payload).toEqual({ questionId: q.id, question: q.text, level: "A2", approve: false });
    const made = {
      natural: { text: "I eat toast.", note: "Simple." },
      academic: { text: "I consume toast.", note: "Formal." },
    };
    expect((await complete(sampleJob, made)).errors).toBeUndefined();
    let detail = await one(q.id);
    expect([detail.samplesState, detail.samplesStatus, detail.samples?.natural.text]).toEqual([
      "DONE",
      "DRAFT",
      "I eat toast.",
    ]);
    expect((await learner("fr")).samples).toBeNull();
    const edit = { ...made, natural: { text: "I usually eat toast.", note: "Everyday words." } };
    const ok = await h.gql(APPROVE_SAMPLES, { siteId: site(), id: q.id, samples: edit }, owner());
    expect(ok.data).toEqual({ approveWritingSamples: { samplesStatus: "APPROVED" } });
    expect((await learner("fr")).samples?.natural).toEqual({ text: "I usually eat toast.", note: "Everyday words." });
    detail = await one(q.id);
    expect(detail.status).toBe("APPROVED"); // approving samples leaves the question as it was

    // Hints asked for before the text was edited are for another question: they're dropped.
    await h.gql(HINTS, { siteId: site(), id: q.id, locale: "de" }, owner());
    const stale = (await claim("writing.hints"))!;
    await h.gql(EDIT, { siteId: site(), id: q.id, text: "What do you usually eat for breakfast?" }, owner());
    expect((await complete(stale, HINTS_RESULT)).errors).toBeUndefined();
    expect((await one(q.id)).hints[2]!.status).toBeNull();
  });

  it("edits and rejects questions, refusing a second copy of one", async () => {
    await h.gql(GENERATE, { siteId: site(), level: "C1", count: 2 }, owner());
    await complete((await claim("writing.questions"))!, {
      ai: true,
      questions: ["Should cities ban cars?", "Is remote work here to stay?"],
    });
    const [a, b] = (await bank({ level: "C1" })).questions as [Item, Item];
    const copy = await h.gql(EDIT, { siteId: site(), id: a.id, text: b.text.toUpperCase() }, owner());
    expect(codeOf(copy)).toBe("CONFLICT");
    expect(codeOf(await h.gql(EDIT, { siteId: site(), id: a.id, text: "  " }, owner()))).toBe("VALIDATION_ERROR");
    const edited = await h.gql(EDIT, { siteId: site(), id: a.id, text: " Should  big cities ban cars? " }, owner());
    expect(edited.data?.updateWritingQuestion).toEqual({ id: a.id, text: "Should big cities ban cars?" });
    expect((await h.gql(DELETE, { siteId: site(), id: b.id }, owner())).data).toEqual({ deleteWritingQuestion: true });
    expect((await bank({ level: "C1" })).questions.map((q) => q.text)).toEqual(["Should big cities ban cars?"]);
    expect((await h.gql(ONE, { siteId: site(), id: b.id }, owner())).data?.writingBankQuestion).toBeNull();
  });

  it("is claimed by a worker asking for all its job types at once", async () => {
    // The worker asks for every type it knows (13 with the bank); none may be cut off the end of the list.
    const others = Array.from({ length: 12 }, (_, i) => `other.type${i}`);
    await h.gql(GENERATE, { siteId: site(), level: "B2", count: 1 }, owner());
    const claimed = await h.gql(CLAIM, { types: [...others, "writing.questions"] }, { worker: true });
    const job = claimed.data?.claimJob as Job;
    expect(job.payload).toMatchObject({ level: "B2" });
    await complete(job, { ai: true, questions: [] });
  });

  it("flags a new question that rewords one the level has, and works it out again after an edit", async () => {
    await h.gql(GENERATE, { siteId: site(), level: "B2", count: 1 }, owner());
    await complete((await claim("writing.questions"))!, { ai: true, questions: ["Why do people like travelling?"] });
    await h.gql(GENERATE, { siteId: site(), level: "B2", count: 3 }, owner());
    const job = (await claim("writing.questions"))!;
    // The worker is told every question in the level, oldest first.
    expect(job.payload.avoid).toContain("Why do people like travelling?");
    await complete(job, {
      ai: true,
      questions: [
        "Why do people enjoy travelling?",
        "What makes a good neighbour?",
        "What makes a good neighbour, in your view?",
      ],
    });
    type Flagged = { id: string; text: string; similarTo: { text: string; status: string; similarity: number } | null };
    const all = async () =>
      ((await h.gql(FLAGS, { siteId: site(), level: "B2" }, owner())).data?.writingBank as { questions: Flagged[] })
        .questions;
    const byText = async (text: string) => (await all()).find((q) => q.text === text)!;
    const reworded = await byText("Why do people enjoy travelling?");
    expect(reworded.similarTo).toMatchObject({ text: "Why do people like travelling?", status: "DRAFT" });
    expect(reworded.similarTo!.similarity).toBeGreaterThanOrEqual(0.6);
    expect((await byText("What makes a good neighbour?")).similarTo).toBeNull();
    // Questions in the same batch are checked against each other too.
    expect((await byText("What makes a good neighbour, in your view?")).similarTo?.text).toBe(
      "What makes a good neighbour?"
    );
    await h.gql(
      EDIT,
      { siteId: site(), id: reworded.id, text: "Would you rather travel alone or in a group?" },
      owner()
    );
    expect((await byText("Would you rather travel alone or in a group?")).similarTo).toBeNull();
  });

  it("makes the hints and samples chosen with the questions once each is approved, approved too if asked", async () => {
    const auto = { hintLocales: ["de", "fr"], samples: true, approve: true };
    expect(
      codeOf(
        await h.gql(
          GENERATE,
          { siteId: site(), level: "A2", count: 1, auto: { ...auto, hintLocales: ["es"] } },
          owner()
        )
      )
    ).toBe("VALIDATION_ERROR");
    await h.gql(GENERATE, { siteId: site(), level: "A2", count: 2, auto }, owner());
    await complete((await claim("writing.questions"))!, {
      ai: true,
      questions: ["Where do you go shopping?", "What pets do your friends have?"],
    });
    const listed = (await h.gql(FLAGS, { siteId: site(), level: "A2" }, owner())).data?.writingBank as {
      questions: { id: string; text: string; auto: unknown }[];
    };
    const keep = listed.questions.find((q) => q.text === "Where do you go shopping?")!;
    const reject = listed.questions.find((q) => q.text === "What pets do your friends have?")!;
    expect(keep.auto).toEqual({ hintLocales: ["fr", "de"], samples: true, approve: true });

    // Nothing is made for a draft, nor for a rejected one: AI time only for approved questions.
    await h.gql(DELETE, { siteId: site(), id: reject.id }, owner());
    expect(await claim("writing.hints")).toBeNull();
    await h.gql(STATUS, { siteId: site(), id: keep.id, status: "APPROVED" }, owner());
    const detail = await one(keep.id);
    expect(detail.hints.map((x) => [x.locale, x.state])).toEqual([
      ["vi", "IDLE"],
      ["fr", "WORKING"],
      ["de", "WORKING"],
    ]);
    expect(detail.samplesState).toBe("WORKING");

    const fr = (await claim("writing.hints"))!;
    expect(fr.payload).toMatchObject({ questionId: keep.id, approve: true });
    await complete(fr, HINTS_RESULT);
    // Hints that fail an admin's checks stay a draft, even when asked to approve them.
    const de = (await claim("writing.hints"))!;
    await complete(de, { ...HINTS_RESULT, starter: { text: "", translation: "" } });
    const samples = (await claim("writing.samples"))!;
    await complete(samples, {
      natural: { text: "I go to the market.", note: "Simple." },
      academic: { text: "I frequent the market.", note: "Formal." },
    });
    const after = await one(keep.id);
    expect(after.hints.map((x) => [x.locale, x.status])).toEqual([
      ["vi", null],
      ["fr", "APPROVED"],
      ["de", "DRAFT"],
    ]);
    expect(after.samplesStatus).toBe("APPROVED");
    const learner = (await h.gql(BY_ID_FULL, { id: keep.id, language: "fr" })).data?.writingQuestion as {
      hints: { ideas: string[] } | null;
      samples: { natural: { text: string } } | null;
    };
    expect(learner.hints?.ideas).toEqual(HINTS_RESULT.ideas);
    expect(learner.samples?.natural.text).toBe("I go to the market.");

    // Approving again later doesn't make them again.
    await h.gql(STATUS, { siteId: site(), id: keep.id, status: "DRAFT" }, owner());
    await h.gql(STATUS, { siteId: site(), id: keep.id, status: "APPROVED" }, owner());
    expect(await claim("writing.hints")).toBeNull();
    expect(await claim("writing.samples")).toBeNull();

    // Without "approve", they wait for a check.
    await h.gql(
      GENERATE,
      { siteId: site(), level: "A2", count: 1, auto: { hintLocales: ["vi"], samples: false, approve: false } },
      owner()
    );
    await complete((await claim("writing.questions"))!, { ai: true, questions: ["What is your favourite shop?"] });
    const next = (
      (await h.gql(FLAGS, { siteId: site(), level: "A2" }, owner())).data?.writingBank as {
        questions: { id: string; text: string }[];
      }
    ).questions.find((q) => q.text === "What is your favourite shop?")!;
    await h.gql(STATUS, { siteId: site(), id: next.id, status: "APPROVED" }, owner());
    await complete((await claim("writing.hints"))!, HINTS_RESULT);
    expect((await one(next.id)).hints[0]!.status).toBe("DRAFT");
  });

  it("keeps real exams out: such drafts aren't saved, and admins can't add them", async () => {
    await h.gql(GENERATE, { siteId: site(), level: "C1", count: 3 }, owner());
    await complete((await claim("writing.questions"))!, {
      ai: true,
      questions: [
        "Some people think zoos are cruel. To what extent do you agree or disagree?",
        "An IELTS question: should museums be free?",
        "Should museums be free for everyone?",
      ],
    });
    const texts = (await bank({ level: "C1" })).questions.map((q) => q.text);
    expect(texts).toContain("Should museums be free for everyone?");
    expect(texts.filter((t) => /zoos|IELTS/.test(t))).toEqual([]);
    const museum = (await bank({ level: "C1" })).questions.find(
      (q) => q.text === "Should museums be free for everyone?"
    )!;
    const edited = await h.gql(EDIT, { siteId: site(), id: museum.id, text: "IELTS Task 2: museums?" }, owner());
    expect(edited.errors?.[0]?.message).toMatch(/no real exam names/);
    await h.gql(STATUS, { siteId: site(), id: museum.id, status: "APPROVED" }, owner());
    const hints = { ...HINTS_RESULT, ideas: ["What band score do you need?"] };
    const refused = await h.gql(APPROVE_HINTS, { siteId: site(), id: museum.id, locale: "vi", hints }, owner());
    expect(codeOf(refused)).toBe("VALIDATION_ERROR");
  });

  it("filters what approved questions still need, and acts on many at once", async () => {
    const BATCH = `mutation($siteId: ID!, $ids: [ID!]!, $action: WritingBatchAction!, $locales: [String!]) {
      batchWritingQuestions(siteId: $siteId, ids: $ids, action: $action, locales: $locales) { changed skipped } }`;
    const NEEDS = `query($siteId: ID!, $noHintsIn: [String!], $noSamples: Boolean) {
      writingBank(siteId: $siteId, level: B1, status: APPROVED, noHintsIn: $noHintsIn, noSamples: $noSamples) {
        questions { id text hintLocales draftHintLocales working samplesStatus } } }`;
    type Need = {
      id: string;
      text: string;
      hintLocales: string[];
      draftHintLocales: string[];
      working: boolean;
      samplesStatus: string | null;
    };
    const byIdOf = (list: Need[], id: string) => list.find((q) => q.id === id);
    const needs = async (vars: Record<string, unknown>) =>
      ((await h.gql(NEEDS, { siteId: site(), ...vars }, owner())).data?.writingBank as { questions: Need[] }).questions;
    const run = async (ids: string[], action: string, locales?: string[]) =>
      (await h.gql(BATCH, { siteId: site(), ids, action, locales }, owner())).data?.batchWritingQuestions;

    const texts = ["Which app do you use most?", "What makes a good teacher?", "Where would you like to live?"];
    await h.gql(GENERATE, { siteId: site(), level: "B1", count: 3 }, owner());
    await complete((await claim("writing.questions"))!, { ai: true, questions: texts });
    const ids = (await bank({ level: "B1", status: "DRAFT" })).questions
      .filter((q) => texts.includes(q.text))
      .map((q) => q.id);
    expect(ids).toHaveLength(3);

    // Approve all three at once; approving again changes nothing.
    expect(await run(ids, "APPROVE")).toEqual({ changed: 3, skipped: 0 });
    expect(await run(ids, "APPROVE")).toEqual({ changed: 0, skipped: 3 });
    expect(codeOf(await h.gql(BATCH, { siteId: site(), ids, action: "MAKE_HINTS" }, owner()))).toBe("VALIDATION_ERROR");
    expect(codeOf(await h.gql(BATCH, { siteId: site(), ids: [], action: "APPROVE" }, owner()))).toBe(
      "VALIDATION_ERROR"
    );
    expect(
      codeOf(await h.gql(BATCH, { siteId: site(), ids, action: "APPROVE" }, { token: h.people.editorA.token }))
    ).toBe("FORBIDDEN");
    const mine = (list: Need[]) => list.filter((q) => texts.includes(q.text));
    expect(mine(await needs({ noHintsIn: ["vi", "fr", "de"] }))).toHaveLength(3);
    const MISSING = `query($siteId: ID!) { writingBank(siteId: $siteId, level: B1) { missing { vi fr de samples } } }`;
    const missing = async () =>
      ((await h.gql(MISSING, { siteId: site() }, owner())).data?.writingBank as { missing: Record<string, number> })
        .missing;
    const before = await missing();
    expect(codeOf(await h.gql(NEEDS, { siteId: site(), noHintsIn: ["es"] }, owner()))).toBe("VALIDATION_ERROR");
    expect(mine(await needs({ noSamples: true }))).toHaveLength(3);

    // Hints in French for two, a job each; the list shows they're being made.
    expect(await run(ids.slice(0, 2), "MAKE_HINTS", ["fr"])).toEqual({ changed: 2, skipped: 0 });
    const noneYet = mine(await needs({ noHintsIn: ["fr"] }));
    expect(noneYet).toHaveLength(3); // still none made: they're only being made
    expect(
      noneYet
        .filter((q) => q.working)
        .map((q) => q.id)
        .sort()
    ).toEqual(ids.slice(0, 2).sort());
    expect(await run(ids, "MAKE_HINTS", ["fr"])).toEqual({ changed: 1, skipped: 2 }); // two already being made
    // Batch-made hints are approved as they arrive, unless they fail the checks (here the third's has no starter).
    for (let i = 0; i < 3; i++) {
      const job = (await claim("writing.hints"))!;
      const bad = job.payload.questionId === ids[2];
      await complete(job, bad ? { ...HINTS_RESULT, starter: { text: "", translation: "" } } : HINTS_RESULT);
    }
    expect(mine(await needs({ noHintsIn: ["fr"] }))).toEqual([]); // all three have French hints now (one a draft)
    // Any ticked language missing counts: none has German.
    expect(mine(await needs({ noHintsIn: ["fr", "de"] }))).toHaveLength(3);
    const byId = new Map(mine(await needs({})).map((q) => [q.id, q]));
    expect(ids.map((id) => [byId.get(id)?.hintLocales, byId.get(id)?.draftHintLocales, byId.get(id)?.working])).toEqual(
      [
        [["fr"], [], false],
        [["fr"], [], false],
        [[], ["fr"], false],
      ]
    );
    // The counts follow: three fewer missing French hints (a draft counts as made), none fewer in the others.
    const after = await missing();
    expect([before.fr! - after.fr!, before.vi! - after.vi!, before.de! - after.de!]).toEqual([3, 0, 0]);
    // The draft that failed still fails: nothing to approve in a batch.
    expect(await run(ids, "APPROVE_HINTS")).toEqual({ changed: 0, skipped: 3 });

    // Batch-made sample answers are approved as they arrive too.
    expect(await run([ids[0]!], "MAKE_SAMPLES")).toEqual({ changed: 1, skipped: 0 });
    const samplesJob = (await claim("writing.samples"))!;
    expect(samplesJob.payload).toMatchObject({ questionId: ids[0], approve: true });
    await complete(samplesJob, {
      natural: { text: "I use maps.", note: "n" },
      academic: { text: "I utilise maps.", note: "a" },
    });
    expect(
      mine(await needs({ noSamples: true }))
        .map((q) => q.id)
        .sort()
    ).toEqual([ids[1], ids[2]].sort());
    expect(byIdOf(mine(await needs({})), ids[0]!)?.samplesStatus).toBe("APPROVED");
    expect(mine(await needs({ noHintsIn: ["fr"], noSamples: true }))).toEqual([]);
    expect(await run(ids, "APPROVE_SAMPLES")).toEqual({ changed: 0, skipped: 3 }); // nothing drafted
    expect(await run([ids[0]!], "MAKE_SAMPLES")).toEqual({ changed: 0, skipped: 1 });

    // Approved questions can't be deleted in a batch: archive them first.
    expect(await run(ids, "DELETE")).toEqual({ changed: 0, skipped: 3 });
    expect(await run(ids, "ARCHIVE")).toEqual({ changed: 3, skipped: 0 });
    expect(await run([...ids, "not-an-id"], "DELETE")).toEqual({ changed: 3, skipped: 0 });
    expect(mine((await bank({ level: "B1" })).questions as unknown as Need[])).toEqual([]);
  });
});
