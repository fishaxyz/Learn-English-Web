import { testDatabaseUrl } from "@english/database/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { codeOf, createHarness, type Harness } from "./helpers";

// The speaking bank (ADR 0042): an admin asks for questions at a level and part, the worker (this test) sends them
// back, the admin approves them and their natural and academic sample answers; learners get approved ones only.
// No language model is called.

const BANK = `query($siteId: ID!, $level: CefrLevel, $part: SpeakingPart, $status: WritingQuestionStatus) {
  speakingBank(siteId: $siteId, level: $level, part: $part, status: $status) {
    state counts { level part status count }
    questions { id level part text prompts topic status samplesState samplesStatus auto { samples approve } } } }`;
const GENERATE = `mutation($siteId: ID!, $level: CefrLevel!, $part: SpeakingPart!, $count: Int!, $topic: String,
  $auto: SpeakingBankAutoInput) {
  generateSpeakingQuestions(siteId: $siteId, level: $level, part: $part, count: $count, topic: $topic, auto: $auto) }`;
const EDIT = `mutation($siteId: ID!, $id: ID!, $text: String!, $prompts: [String!], $topic: String) {
  updateSpeakingQuestion(siteId: $siteId, id: $id, text: $text, prompts: $prompts, topic: $topic) { text prompts } }`;
const STATUS = `mutation($siteId: ID!, $id: ID!, $status: WritingQuestionStatus!) {
  setSpeakingQuestionStatus(siteId: $siteId, id: $id, status: $status) { status samplesState } }`;
const DELETE = `mutation($siteId: ID!, $id: ID!) { deleteSpeakingQuestion(siteId: $siteId, id: $id) }`;
const SAMPLES = `mutation($siteId: ID!, $id: ID!) { generateSpeakingSamples(siteId: $siteId, id: $id) }`;
const APPROVE_SAMPLES = `mutation($siteId: ID!, $id: ID!, $samples: [WritingSamplesInput!]!) {
  approveSpeakingSamples(siteId: $siteId, id: $id, samples: $samples) { samplesStatus samples { natural { text } } } }`;
const CLAIM = `mutation($types: [String!]!) { claimJob(types: $types) { id payload claimToken } }`;
const COMPLETE = `mutation($job: ID!, $token: String!, $result: JobPayload!) {
  completeJob(jobId: $job, claimToken: $token, result: $result) }`;
const RANDOM = `query($level: CefrLevel!, $part: SpeakingPart!, $exclude: [ID!]) {
  randomSpeakingQuestion(level: $level, part: $part, exclude: $exclude) {
    id part text prompts samples { natural { text note } academic { text } } } }`;
const LIST = `query($level: CefrLevel!, $part: SpeakingPart!) { speakingQuestions(level: $level, part: $part) { id text } }`;

type Item = {
  id: string;
  level: string;
  part: string;
  text: string;
  prompts: string[];
  topic: string | null;
  status: string;
  samplesState: string;
  samplesStatus: string | null;
  auto: { samples: boolean; approve: boolean } | null;
};
type Job = { id: string; claimToken: string; payload: Record<string, unknown> };
const SAMPLE_RESULT = {
  natural: { text: "Well, I'd go to the beach, honestly.", note: "Contractions and a friendly tone." },
  academic: { text: "I would, without doubt, choose the coast.", note: "Formal words." },
};

describe.skipIf(!testDatabaseUrl)("the speaking bank", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  }, 60_000);
  afterAll(async () => h?.drop());

  const owner = () => ({ token: h.people.ownerA.token });
  const site = () => h.a.siteId;
  const bank = async (vars: Record<string, unknown> = {}) =>
    (await h.gql(BANK, { siteId: site(), ...vars }, owner())).data?.speakingBank as {
      state: string;
      counts: { level: string; part: string; status: string; count: number }[];
      questions: Item[];
    };
  const claim = async (type: string) =>
    (await h.gql(CLAIM, { types: [type] }, { worker: true })).data?.claimJob as Job | null;
  const complete = (job: Job, result: unknown) =>
    h.gql(COMPLETE, { job: job.id, token: job.claimToken, result }, { worker: true });

  it("is for owners and admins only", async () => {
    for (const person of [h.people.editorA, h.people.reviewerA, h.people.viewerA]) {
      expect(codeOf(await h.gql(BANK, { siteId: site() }, { token: person.token }))).toBe("FORBIDDEN");
      const asked = await h.gql(
        GENERATE,
        { siteId: site(), level: "B1", part: "PART_1", count: 2 },
        { token: person.token }
      );
      expect(codeOf(asked)).toBe("FORBIDDEN");
    }
    expect(codeOf(await h.gql(BANK, { siteId: site() }, { token: h.people.editorB.token }))).toBe("NOT_FOUND");
    expect(codeOf(await h.gql(BANK, { siteId: site() }))).toBe("UNAUTHENTICATED");
    const admin = await h.editor(site(), "ADMIN");
    expect(codeOf(await h.gql(BANK, { siteId: site() }, { token: admin.token }))).toBeUndefined();
  });

  it("makes drafts by level and part in the background, keeping a part 2 card's prompts", async () => {
    expect((await bank()).state).toBe("IDLE");
    const ask = (vars: Record<string, unknown>) => h.gql(GENERATE, { siteId: site(), ...vars }, owner());
    expect(codeOf(await ask({ level: "A1", part: "PART_1", count: 1 }))).toBe("VALIDATION_ERROR");
    expect(codeOf(await ask({ level: "B1", part: "PART_2", count: 11 }))).toBe("VALIDATION_ERROR");
    const asked = await ask({
      level: "B1",
      part: "PART_2",
      count: 3,
      topic: " travel ",
      auto: { samples: true, approve: false },
    });
    expect(asked.data).toEqual({ generateSpeakingQuestions: true });
    expect((await bank()).state).toBe("WORKING");
    expect(codeOf(await ask({ level: "B2", part: "PART_1", count: 1 }))).toBe("CONFLICT");

    const job = await claim("speaking.questions");
    expect(job?.payload).toMatchObject({ level: "B1", part: 2, count: 3, topic: "travel", avoid: [] });
    const done = await complete(job!, {
      ai: true,
      questions: [
        { text: "Describe a trip you enjoyed.", prompts: ["where you went", "who you went with", "and explain why"] },
        { text: "Describe a trip you enjoyed?", prompts: ["a repeat"] }, // the same question: skipped
        { text: "Describe your IELTS speaking test.", prompts: ["no"] }, // names an exam: skipped
        { text: "Describe a beach you know.", prompts: ["where it is", "Speaking task 2 tips", "and explain why"] },
      ],
    });
    expect(done.errors).toBeUndefined();
    const { state, questions, counts } = await bank();
    expect(state).toBe("DONE");
    expect(questions.map((q) => [q.text, q.prompts, q.part, q.status, q.topic])).toEqual(
      [
        [
          "Describe a trip you enjoyed.",
          ["where you went", "who you went with", "and explain why"],
          "PART_2",
          "DRAFT",
          "travel",
        ],
        ["Describe a beach you know.", ["where it is", "and explain why"], "PART_2", "DRAFT", "travel"],
      ].sort((a, b) => questions.findIndex((q) => q.text === a[0]) - questions.findIndex((q) => q.text === b[0]))
    );
    expect(counts).toEqual([{ level: "B1", part: "PART_2", status: "DRAFT", count: 2 }]);
    expect(questions[0]?.auto).toEqual({ samples: true, approve: false });
    // Learners see nothing yet.
    expect((await h.gql(RANDOM, { level: "B1", part: "PART_2" })).data?.randomSpeakingQuestion).toBeNull();
  });

  it("edits, approves (which makes its samples), and learners get approved questions with approved samples", async () => {
    const [trip, beach] = [...(await bank({ level: "B1", part: "PART_2" })).questions].sort((a, b) =>
      a.text.localeCompare(b.text)
    );
    // Editing: the text and a card's prompts; nothing naming an exam.
    const edited = await h.gql(
      EDIT,
      {
        siteId: site(),
        id: beach!.id,
        text: "Describe a beach you love.",
        prompts: ["where it is", " ", "and explain why"],
      },
      owner()
    );
    expect(edited.data?.updateSpeakingQuestion).toEqual({
      text: "Describe a beach you love.",
      prompts: ["where it is", "and explain why"],
    });
    const exam = await h.gql(EDIT, { siteId: site(), id: beach!.id, text: "Describe your IELTS day." }, owner());
    expect(codeOf(exam)).toBe("VALIDATION_ERROR");
    expect(codeOf(await h.gql(SAMPLES, { siteId: site(), id: trip!.id }, owner()))).toBe("CONFLICT"); // a draft

    // Approving it starts its sample answers (it was made with them).
    const approved = await h.gql(STATUS, { siteId: site(), id: trip!.id, status: "APPROVED" }, owner());
    expect(approved.data?.setSpeakingQuestionStatus).toEqual({ status: "APPROVED", samplesState: "WORKING" });
    const learner = await h.gql(RANDOM, { level: "B1", part: "PART_2" });
    expect(learner.data?.randomSpeakingQuestion).toMatchObject({ id: trip!.id, prompts: trip!.prompts, samples: null });

    const job = await claim("speaking.samples");
    // Three sets: three different ways of answering, each natural and academic.
    expect(job?.payload).toMatchObject({ question: trip!.text, prompts: trip!.prompts, level: "B1", part: 2, sets: 3 });
    const three = [1, 2, 3].map((n) => ({
      natural: { ...SAMPLE_RESULT.natural, text: `${SAMPLE_RESULT.natural.text} ${n}` },
      academic: { ...SAMPLE_RESULT.academic, text: `${SAMPLE_RESULT.academic.text} ${n}` },
    }));
    expect((await complete(job!, { sets: three })).errors).toBeUndefined();
    const drafted = (await bank({ status: "APPROVED" })).questions[0];
    expect(drafted).toMatchObject({ samplesState: "DONE", samplesStatus: "DRAFT" });
    // Drafted samples aren't for learners yet.
    expect((await h.gql(RANDOM, { level: "B1", part: "PART_2" })).data?.randomSpeakingQuestion).toMatchObject({
      samples: null,
    });

    const ok = await h.gql(
      APPROVE_SAMPLES,
      {
        siteId: site(),
        id: trip!.id,
        samples: [{ ...three[0]!, natural: { text: " Well, the beach! ", note: "Friendly." } }, three[1], three[2]],
      },
      owner()
    );
    expect(ok.data?.approveSpeakingSamples).toEqual({
      samplesStatus: "APPROVED",
      samples: [
        { natural: { text: "Well, the beach!" } },
        { natural: { text: three[1]!.natural.text } },
        { natural: { text: three[2]!.natural.text } },
      ],
    });
    const got = (await h.gql(RANDOM, { level: "B1", part: "PART_2" })).data?.randomSpeakingQuestion as {
      samples: { natural: { text: string }; academic: { text: string } }[];
    };
    expect(got.samples.map((x) => x.natural.text)).toEqual([
      "Well, the beach!",
      three[1]!.natural.text,
      three[2]!.natural.text,
    ]);
    expect(got.samples[0]!.academic.text).toBe(three[0]!.academic.text);
    // One to three sets only.
    const tooMany = await h.gql(
      APPROVE_SAMPLES,
      { siteId: site(), id: trip!.id, samples: [...three, three[0]] },
      owner()
    );
    expect(codeOf(tooMany)).toBe("VALIDATION_ERROR");
    // The list for browsing: approved only, by level and part. A1 is asked as A2: none there.
    expect((await h.gql(LIST, { level: "B1", part: "PART_2" })).data?.speakingQuestions).toEqual([
      { id: trip!.id, text: trip!.text },
    ]);
    expect((await h.gql(LIST, { level: "B1", part: "PART_1" })).data?.speakingQuestions).toEqual([]);
    expect((await h.gql(RANDOM, { level: "A1", part: "PART_2" })).data?.randomSpeakingQuestion).toBeNull();

    // Rejecting a draft deletes it.
    expect((await h.gql(DELETE, { siteId: site(), id: beach!.id }, owner())).data).toEqual({
      deleteSpeakingQuestion: true,
    });
    expect((await bank({ status: "DRAFT" })).questions).toEqual([]);
  });

  it("reads every sample answer aloud in one voice; learners get the files that still match their answer", async () => {
    const VOICE = `mutation($siteId: ID!, $id: ID!, $voiceId: ID!) {
      generateSpeakingVoice(siteId: $siteId, id: $id, voiceId: $voiceId) }`;
    const ADMIN = `query($siteId: ID!, $id: ID!) { speakingBankQuestion(siteId: $siteId, id: $id) {
      voiceState voice { voiceName label files { set kind url durationMs stale } } } }`;
    const UPLOAD = `mutation($job: ID!, $token: String!, $type: String!) {
      createJobUpload(jobId: $job, claimToken: $token, contentType: $type) { objectKey } }`;
    const PUBLIC = `query($id: ID!) { speakingQuestion(id: $id) { voice { label files { set kind url stale } } } }`;
    const [trip] = (await bank({ status: "APPROVED" })).questions;
    const id = trip!.id;

    // Only an existing voice; only for a question with sample answers (the test catalog's voices).
    expect(codeOf(await h.gql(VOICE, { siteId: site(), id, voiceId: "nobody" }, owner()))).toBe("VALIDATION_ERROR");
    expect(
      codeOf(await h.gql(VOICE, { siteId: site(), id, voiceId: "fake-woman-uk" }, { token: h.people.editorA.token }))
    ).toBe("FORBIDDEN");
    expect((await h.gql(VOICE, { siteId: site(), id, voiceId: "fake-woman-uk" }, owner())).data).toEqual({
      generateSpeakingVoice: true,
    });
    expect(codeOf(await h.gql(VOICE, { siteId: site(), id, voiceId: "fake-man-us" }, owner()))).toBe("CONFLICT");

    // The worker gets all six answers: three sets, natural and academic.
    const job = await claim("speaking.voice");
    const items = (job!.payload as { items: { set: number; kind: string; text: string }[] }).items;
    expect(items.map((i) => `${i.set}:${i.kind}`)).toEqual([
      "0:natural",
      "0:academic",
      "1:natural",
      "1:academic",
      "2:natural",
      "2:academic",
    ]);
    expect(items[0]!.text).toBe("Well, the beach!");
    const files = [];
    for (const item of items) {
      const upload = await h.gql(
        UPLOAD,
        { job: job!.id, token: job!.claimToken, type: "audio/mpeg" },
        { worker: true }
      );
      const objectKey = (upload.data?.createJobUpload as { objectKey: string }).objectKey;
      expect(objectKey).toMatch(new RegExp(`^${site()}/speaking/`));
      files.push({
        set: item.set,
        kind: item.kind,
        objectKey,
        mimeType: "audio/mpeg",
        bytes: 100,
        checksumSha256: "x",
        durationMs: 1500,
      });
    }
    expect((await complete(job!, { provider: "fake", files })).errors).toBeUndefined();

    const admin = (await h.gql(ADMIN, { siteId: site(), id }, owner())).data?.speakingBankQuestion as {
      voiceState: string;
      voice: { voiceName: string; label: string; files: { set: number; kind: string; url: string; stale: boolean }[] };
    };
    expect(admin.voiceState).toBe("DONE");
    expect(admin.voice.label).toBe("Woman · UK");
    expect(admin.voice.files).toHaveLength(6);
    expect(admin.voice.files.every((f) => !f.stale && /\?exp=/.test(f.url))).toBe(true); // short-lived links
    const learner = (await h.gql(PUBLIC, { id })).data?.speakingQuestion as {
      voice: { files: { set: number; kind: string; url: string }[] };
    };
    expect(learner.voice.files).toHaveLength(6);
    expect(learner.voice.files[0]!.url).toMatch(/\/media\/words\/[0-9a-f-]{36}\.mp3$/); // lasting links

    // An answer edited after it was read: its file is stale for admins, and learners don't get it.
    const sets = (await h.gql(RANDOM, { level: "B1", part: "PART_2" })).data?.randomSpeakingQuestion as {
      samples: { natural: { text: string; note: string }; academic: { text: string } }[];
    };
    const edited = sets.samples.map((x, i) => ({
      natural: { text: i === 0 ? "Well, the sea!" : x.natural.text, note: x.natural.note },
      academic: { text: x.academic.text, note: "Formal." },
    }));
    expect((await h.gql(APPROVE_SAMPLES, { siteId: site(), id, samples: edited }, owner())).errors).toBeUndefined();
    const after = (await h.gql(ADMIN, { siteId: site(), id }, owner())).data?.speakingBankQuestion as {
      voice: { files: { set: number; kind: string; stale: boolean }[] };
    };
    expect(after.voice.files.filter((f) => f.stale).map((f) => `${f.set}:${f.kind}`)).toEqual(["0:NATURAL"]);
    const learnerAfter = (await h.gql(PUBLIC, { id })).data?.speakingQuestion as { voice: { files: unknown[] } };
    expect(learnerAfter.voice.files).toHaveLength(5);
  });

  it("translates every sample answer into the chosen languages; learners see them at once, admins can correct them", async () => {
    const TRANSLATE = `mutation($siteId: ID!, $id: ID!, $locales: [String!]!) {
      generateSpeakingTranslations(siteId: $siteId, id: $id, locales: $locales) }`;
    const FIX = `mutation($siteId: ID!, $id: ID!, $locale: String!, $set: Int!, $kind: SpeakingAnswerKind!, $text: String!) {
      updateSpeakingTranslation(siteId: $siteId, id: $id, locale: $locale, set: $set, kind: $kind, text: $text) {
        translations { locale set kind text stale } } }`;
    const ADMIN = `query($siteId: ID!, $id: ID!) { speakingBankQuestion(siteId: $siteId, id: $id) {
      translateState translations { locale set kind text stale } } }`;
    const PUBLIC = `query($id: ID!) { speakingQuestion(id: $id) {
      samples { natural { text note } academic { text note } } translations { locale set kind text } } }`;
    const [q] = (await bank({ status: "APPROVED" })).questions;
    const id = q!.id;

    expect(codeOf(await h.gql(TRANSLATE, { siteId: site(), id, locales: ["es"] }, owner()))).toBe("VALIDATION_ERROR");
    expect(codeOf(await h.gql(TRANSLATE, { siteId: site(), id, locales: [] }, owner()))).toBe("VALIDATION_ERROR");
    expect((await h.gql(TRANSLATE, { siteId: site(), id, locales: ["vi", "fr"] }, owner())).data).toEqual({
      generateSpeakingTranslations: true,
    });
    expect(codeOf(await h.gql(TRANSLATE, { siteId: site(), id, locales: ["de"] }, owner()))).toBe("CONFLICT");

    // Admins watch it step by step: queued, then working (the worker says how far it has got), then done.
    const TASK = `query($siteId: ID!, $id: ID!) { speakingBankQuestion(siteId: $siteId, id: $id) {
      translateTask { phase startedAt finishedAt done total attempt maxAttempts error } } }`;
    const task = async () =>
      ((await h.gql(TASK, { siteId: site(), id }, owner())).data?.speakingBankQuestion as { translateTask: unknown })
        .translateTask as {
        phase: string;
        startedAt: string | null;
        finishedAt: string | null;
        done: number;
        total: number;
      };
    expect(await task()).toMatchObject({ phase: "WAITING", startedAt: null, done: 0, total: 12 });

    const job = await claim("speaking.translate");
    expect(await task()).toMatchObject({ phase: "WORKING", done: 0, total: 12, finishedAt: null });
    expect((await task()).startedAt).toBeTruthy();
    const PROGRESS = `mutation($job: ID!, $token: String!, $done: Int!, $total: Int!) {
      renewJobLease(jobId: $job, claimToken: $token, done: $done, total: $total) }`;
    await h.gql(PROGRESS, { job: job!.id, token: job!.claimToken, done: 3, total: 12 }, { worker: true });
    expect(await task()).toMatchObject({ phase: "WORKING", done: 3, total: 12 });
    const payload = job!.payload as { locales: string[]; items: { set: number; kind: string; text: string }[] };
    expect(payload.locales).toEqual(["vi", "fr"]);
    expect(payload.items).toHaveLength(6);
    const items = payload.locales.flatMap((locale) =>
      payload.items.map((i) => ({ locale, set: i.set, kind: i.kind, text: `[${locale}] ${i.text}` }))
    );
    expect((await complete(job!, { ai: true, items })).errors).toBeUndefined();

    const admin = (await h.gql(ADMIN, { siteId: site(), id }, owner())).data?.speakingBankQuestion as {
      translateState: string;
      translations: { locale: string; set: number; kind: string; text: string; stale: boolean }[];
    };
    expect(admin.translateState).toBe("DONE");
    expect(await task()).toMatchObject({ phase: "DONE", done: 12, total: 12 });
    expect((await task()).finishedAt).toBeTruthy();
    expect(admin.translations).toHaveLength(12);
    expect(admin.translations.slice(0, 2).map((t) => [t.locale, t.set, t.kind])).toEqual([
      ["vi", 0, "NATURAL"],
      ["fr", 0, "NATURAL"],
    ]);
    const learner = (await h.gql(PUBLIC, { id })).data?.speakingQuestion as {
      samples: { natural: { text: string; note: string }; academic: { text: string; note: string } }[];
      translations: { locale: string; set: number; kind: string; text: string }[];
    };
    expect(learner.translations).toHaveLength(12);
    expect(learner.translations[0]).toEqual({
      locale: "vi",
      set: 0,
      kind: "NATURAL",
      text: `[vi] ${learner.samples[0]!.natural.text}`,
    });

    // An admin's correction.
    const fixed = await h.gql(
      FIX,
      { siteId: site(), id, locale: "vi", set: 1, kind: "ACADEMIC", text: " Tôi cho rằng… " },
      owner()
    );
    const after = (
      fixed.data?.updateSpeakingTranslation as {
        translations: { locale: string; set: number; kind: string; text: string }[];
      }
    ).translations;
    expect(after.find((t) => t.locale === "vi" && t.set === 1 && t.kind === "ACADEMIC")?.text).toBe("Tôi cho rằng…");

    // An answer edited after it was translated: stale for admins, gone for learners (in every language).
    const edited = learner.samples.map((x, i) => ({
      natural: { text: i === 2 ? "Well, the mountains!" : x.natural.text, note: x.natural.note },
      academic: x.academic,
    }));
    expect((await h.gql(APPROVE_SAMPLES, { siteId: site(), id, samples: edited }, owner())).errors).toBeUndefined();
    const stale = (
      (await h.gql(ADMIN, { siteId: site(), id }, owner())).data?.speakingBankQuestion as typeof admin
    ).translations
      .filter((t) => t.stale)
      .map((t) => `${t.locale}:${t.set}:${t.kind}`);
    expect(stale).toEqual(["vi:2:NATURAL", "fr:2:NATURAL"]);
    const learnerAfter = (await h.gql(PUBLIC, { id })).data?.speakingQuestion as typeof learner;
    expect(learnerAfter.translations).toHaveLength(10);
  });

  it("makes one set again (or all of them), and the remade sets lose their translations", async () => {
    const ONE = `mutation($siteId: ID!, $id: ID!, $set: Int) { generateSpeakingSamples(siteId: $siteId, id: $id, set: $set) }`;
    const ADMIN = `query($siteId: ID!, $id: ID!) { speakingBankQuestion(siteId: $siteId, id: $id) {
      samplesStatus samples { natural { text } academic { text } } translations { set } } }`;
    type Admin = {
      samplesStatus: string;
      samples: { natural: { text: string }; academic: { text: string } }[];
      translations: { set: number }[];
    };
    const admin = async () => (await h.gql(ADMIN, { siteId: site(), id }, owner())).data?.speakingBankQuestion as Admin;
    const [q] = (await bank({ status: "APPROVED" })).questions;
    const id = q!.id;
    const before = await admin();
    expect(before.samples).toHaveLength(3);
    expect(new Set(before.translations.map((t) => t.set))).toEqual(new Set([0, 1, 2]));

    expect(codeOf(await h.gql(ONE, { siteId: site(), id, set: 5 }, owner()))).toBe("VALIDATION_ERROR");
    expect((await h.gql(ONE, { siteId: site(), id, set: 1 }, owner())).errors).toBeUndefined();
    const job = await claim("speaking.samples");
    const payload = job!.payload as { sets: number; set: number; earlier: string[] };
    // Only set 1 is asked for, knowing the other two sets' four answers.
    expect(payload).toMatchObject({ sets: 1, set: 1 });
    expect(payload.earlier).toEqual([
      before.samples[0]!.natural.text,
      before.samples[0]!.academic.text,
      before.samples[2]!.natural.text,
      before.samples[2]!.academic.text,
    ]);
    const fresh = {
      natural: { text: "Honestly, I'd pick the countryside.", note: "x" },
      academic: { text: "I would favour rural areas.", note: "y" },
    };
    expect((await complete(job!, { sets: [fresh] })).errors).toBeUndefined();
    const one = await admin();
    expect(one.samplesStatus).toBe("DRAFT");
    expect(one.samples.map((x) => x.natural.text)).toEqual([
      before.samples[0]!.natural.text,
      fresh.natural.text,
      before.samples[2]!.natural.text,
    ]);
    // Set 1's translations are gone; the other sets keep theirs.
    expect(new Set(one.translations.map((t) => t.set))).toEqual(new Set([0, 2]));

    // All sets again: every translation goes.
    expect((await h.gql(ONE, { siteId: site(), id }, owner())).errors).toBeUndefined();
    const all = await claim("speaking.samples");
    expect((all!.payload as { sets: number; set?: number }).set).toBeUndefined();
    expect((await complete(all!, { sets: [fresh, fresh, fresh] })).errors).toBeUndefined();
    expect((await admin()).translations).toEqual([]);
  });

  it("adds an uploaded pack as drafts with hints and samples, which learners get once approved", async () => {
    const IMPORT = `mutation($siteId: ID!, $level: CefrLevel!, $part: SpeakingPart!, $topic: String,
      $questions: [SpeakingImportQuestionInput!]!) {
      importSpeakingQuestions(siteId: $siteId, level: $level, part: $part, topic: $topic, questions: $questions) {
        added skipped } }`;
    const HINTS = `mutation($siteId: ID!, $id: ID!, $hints: SpeakingHintsInput) {
      updateSpeakingHints(siteId: $siteId, id: $id, hints: $hints) { hints { ideas words { text translation } } } }`;
    const PUBLIC = `query($id: ID!) { speakingQuestion(id: $id) {
      samples { natural { text } } hints { ideas start { text translation } words { text translation }
      structures { pattern example translation } } } }`;
    const hints = {
      ideas: ["Do I work, study, or do both?"],
      start: { text: "I'm a student.", translation: "Tôi là sinh viên." },
      words: [{ text: "work full-time", translation: "làm việc toàn thời gian" }],
      structures: [{ pattern: "I hope to + verb", example: "I hope to work abroad.", translation: "Tôi hy vọng…" }],
    };
    const set = (n: number) => ({
      natural: { text: `I'm a student, sample ${n}.`, note: "" },
      academic: { text: `I am a student, sample ${n}.`, note: "" },
    });
    const pack = [
      { text: "Do you work or are you a student?", hints, samples: [set(1), set(2), set(3)] },
      { text: "Do you like cooking?", samples: [set(1)] },
    ];
    const vars = { siteId: site(), level: "B1", part: "PART_1", topic: "everyday life", questions: pack };

    // Admins only.
    expect(codeOf(await h.gql(IMPORT, vars, { token: h.people.editorA.token }))).toBe("FORBIDDEN");
    expect((await h.gql(IMPORT, vars, owner())).data).toEqual({ importSpeakingQuestions: { added: 2, skipped: [] } });
    // The same pack again: both are already in the bank.
    expect((await h.gql(IMPORT, vars, owner())).data?.importSpeakingQuestions).toEqual({
      added: 0,
      skipped: ["Do you work or are you a student?", "Do you like cooking?"],
    });
    expect(
      codeOf(
        await h.gql(
          IMPORT,
          { ...vars, questions: [{ text: "Hi?", samples: [set(1), set(2), set(3), set(4)] }] },
          owner()
        )
      )
    ).toBe("VALIDATION_ERROR");

    // Drafts, with their samples; approving the question makes it live with its hints and samples.
    const draft = (await bank({ status: "DRAFT", level: "B1", part: "PART_1" })).questions.find(
      (q) => q.text === "Do you work or are you a student?"
    );
    expect(draft?.samplesStatus).toBe("APPROVED");
    expect((await h.gql(PUBLIC, { id: draft!.id })).data?.speakingQuestion).toBeNull();
    await h.gql(STATUS, { siteId: site(), id: draft!.id, status: "APPROVED" }, owner());
    const live = (await h.gql(PUBLIC, { id: draft!.id })).data?.speakingQuestion as {
      samples: unknown[];
      hints: typeof hints;
    };
    expect(live.samples).toHaveLength(3);
    expect(live.hints).toEqual(hints);
    // Approving didn't queue the AI for samples it already has.
    expect(await claim("speaking.samples")).toBeNull();

    // Admins edit the hints; empty hints remove them.
    const edited = await h.gql(
      HINTS,
      { siteId: site(), id: draft!.id, hints: { ...hints, ideas: ["  What is my job?  "], words: [] } },
      owner()
    );
    expect(edited.data?.updateSpeakingHints).toEqual({ hints: { ideas: ["What is my job?"], words: [] } });
    const cleared = await h.gql(
      HINTS,
      { siteId: site(), id: draft!.id, hints: { ideas: [""], start: null, words: [], structures: [] } },
      owner()
    );
    expect(cleared.data?.updateSpeakingHints).toEqual({ hints: null });
  });
});
