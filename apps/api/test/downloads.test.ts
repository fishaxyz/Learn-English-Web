import { testDatabaseUrl } from "@english/database/testing";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { answerKey, readingTest, vocabulary, type Block } from "../src/modules/downloads/document";
import { publishedLesson } from "../src/modules/downloads/lesson";
import type { RichTextDocument } from "../src/modules/rich-text";
import { createHarness, type Harness } from "./helpers";

// A published lesson's downloads (ADR 0013): the Reading test, the answer key and the vocabulary, as PDF and Word.

const CREATE = `mutation($input: CreateResourceInput!) { createResource(input: $input) { id localizations { id } } }`;
const SAVE = `mutation($id: ID!, $v: Int!, $sets: ExercisePayload!) {
  saveExerciseSets(localizationId: $id, lockVersion: $v, sets: $sets) { id } }`;
const ADD_SHEET = `mutation($loc: ID!, $sheet: String!) {
  addLexicalSheet(localizationId: $loc, sheet: $sheet, language: "vi") { added } }`;
const DRAFT = `query($id: ID!) { editorialResource(id: $id) { localizations { draft { id lockVersion
  lexicalItems { id kind } } } } }`;
const APPROVE = `mutation($loc: ID!, $items: [LexicalItemApproval!]!) { approveLexicalItems(localizationId: $loc, items: $items) }`;
const PUBLISH_NOW = `mutation($id: ID!, $v: Int!) { publishNow(localizationId: $id, lockVersion: $v) { id } }`;
const START = `mutation($id: ID!) { startDraft(localizationId: $id) { id } }`;
const PUBLIC = `query { resourceBySlug(kind: READING, slug: "dark") { ... on ReadingResource {
  downloads { file format url } } } }`;

const doc = (...paragraphs: string[]): RichTextDocument => ({
  type: "doc",
  content: paragraphs.map((text, i) => ({
    type: "paragraph",
    attrs: { id: `para-${i + 1}` },
    content: [{ type: "text", text }],
  })),
});

const SETS = [
  {
    title: "Questions 1–2",
    instructions: "Which paragraph contains the following information? Write the correct letter, A–C.",
    questions: [
      {
        type: "MATCHING",
        prompt: {
          variant: "INFORMATION",
          items: [
            { itemId: "i1", text: "an estimate of the people affected" },
            { itemId: "i2", text: "a solution" },
          ],
          reuse: true,
        },
        options: ["A", "B", "C"],
        grading: {
          type: "MATCHING",
          matches: [
            { itemId: "i1", option: 0 },
            { itemId: "i2", option: 2 },
          ],
        },
        explanation: "1. Paragraph A\n→ Khảo sát 2019 đưa ra con số ước tính hơn 80%.",
      },
    ],
  },
  {
    title: "Questions 3",
    instructions: "Do the following statements agree with the information given in the Reading Passage?",
    questions: [
      {
        type: "TRUE_FALSE_NOT_GIVEN",
        prompt: { statement: "Most insects survived until morning." },
        grading: { type: "TRUE_FALSE_NOT_GIVEN", answer: "NOT_GIVEN" },
      },
    ],
  },
  {
    title: "Questions 4–5: Reducing light pollution",
    instructions: "Complete the summary below. Choose NO MORE THAN TWO WORDS from the passage for each answer.",
    questions: [
      {
        type: "COMPLETION",
        prompt: {
          variant: "SUMMARY",
          segments: [
            { text: "Light is directed " },
            { gapId: "g1" },
            { text: " and lamps are cheap to " },
            { gapId: "g2" },
            { text: "." },
          ],
          wordLimit: 2,
        },
        grading: {
          type: "COMPLETION",
          gaps: [
            { gapId: "g1", accepted: ["downwards", "downward"] },
            { gapId: "g2", accepted: ["run"] },
          ],
        },
      },
    ],
  },
  {
    title: "Questions 6",
    instructions: "Choose the correct letter, A, B or C.",
    questions: [
      {
        type: "SINGLE_CHOICE",
        prompt: { stem: "What did Marsh count?" },
        options: ["birds", "insects", "trees"],
        grading: { type: "SINGLE_CHOICE", correctOption: 1 },
      },
    ],
  },
];

const SHEET = `A. Vocabulary
1. disrupt (v) /dɪsˈrʌpt/ – làm gián đoạn
to stop something from continuing in its normal way
Usage: disrupt + a cycle/routine/service
Example: That rhythm has been disrupted on an extraordinary scale.
→ Nhịp điệu đó đã bị phá vỡ ở quy mô phi thường.
Synonyms:
  interrupt – neutral (làm gián đoạn tạm thời)
Note: ❌ disruptt → ✅ disrupt

E. Paraphrase pairs
2. one in three of them died ↔ most insects survived – phần lớn sống sót (Q3)`;

const texts = (blocks: Block[]) =>
  blocks.map((b) =>
    b.type === "paragraph"
      ? `${b.label ? `${b.label}| ` : ""}${b.runs.map((r) => r.text).join("")}`
      : b.type === "box"
        ? `[${b.lines.map((l) => `${l.label ?? ""} ${l.runs.map((r) => r.text).join("")}`).join(" / ")}]`
        : b.type === "pageBreak"
          ? "---"
          : `${b.type}: ${b.text}`
  );

describe.skipIf(!testDatabaseUrl)("lesson downloads", () => {
  let h: Harness;
  let server: Server;
  let origin: string;
  let localizationId: string;
  let resourceId: string;
  let revisionId: string;
  beforeAll(async () => {
    h = await createHarness();
    server = createServer(h.handler).listen(0);
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 60_000);
  afterAll(async () => {
    server?.close();
    await h?.drop();
  });
  const owner = () => ({ token: h.people.ownerA.token });
  const draft = async () =>
    (
      (await h.gql(DRAFT, { id: resourceId }, owner())).data?.editorialResource as {
        localizations: { draft: { id: string; lockVersion: number; lexicalItems: { id: string; kind: string }[] } }[];
      }
    ).localizations[0]!.draft;
  const local = (url: string) => url.replace("http://api.test", origin);

  it("lists and serves a published lesson's files, as PDF and Word", async () => {
    const created = await h.gql(
      CREATE,
      {
        input: {
          siteId: h.a.siteId,
          kind: "READING",
          slug: "dark",
          title: "The Vanishing Dark",
          body: doc(
            "More than 80 per cent of the world's population lives under artificial light.",
            "Roughly one in three of them died before dawn.",
            "That rhythm has been disrupted on an extraordinary scale."
          ),
        },
      },
      owner()
    );
    expect(created.errors).toBeUndefined();
    ({ id: resourceId } = created.data?.createResource as { id: string });
    localizationId = (created.data?.createResource as { localizations: { id: string }[] }).localizations[0]!.id;
    const saved = await h.gql(SAVE, { id: localizationId, v: (await draft()).lockVersion, sets: SETS }, owner());
    expect(saved.errors).toBeUndefined();
    expect((await h.gql(ADD_SHEET, { loc: localizationId, sheet: SHEET }, owner())).errors).toBeUndefined();
    const d = await draft();
    await h.gql(
      APPROVE,
      { loc: localizationId, items: d.lexicalItems.map((i) => ({ id: i.id, kind: i.kind })) },
      owner()
    );
    expect(
      (await h.gql(PUBLISH_NOW, { id: localizationId, v: (await draft()).lockVersion }, owner())).errors
    ).toBeUndefined();
    revisionId = d.id;

    const downloads = (
      (await h.gql(PUBLIC)).data?.resourceBySlug as { downloads: { file: string; format: string; url: string }[] }
    ).downloads;
    expect(downloads.map((x) => [x.file, x.format, x.url])).toEqual(
      ["reading-test", "answer-key", "vocabulary"].flatMap((f, i) =>
        ["PDF", "DOCX"].map((format) => [
          ["READING_TEST", "ANSWER_KEY", "VOCABULARY"][i],
          format,
          `http://api.test/downloads/${revisionId}/${f}.${format.toLowerCase()}`,
        ])
      )
    );

    for (const { url, format } of downloads) {
      const res = await fetch(local(url));
      expect(res.status).toBe(200);
      const body = Buffer.from(await res.arrayBuffer());
      if (format === "PDF") {
        expect(res.headers.get("content-type")).toBe("application/pdf");
        expect(body.subarray(0, 5).toString()).toBe("%PDF-");
      } else {
        expect(res.headers.get("content-type")).toMatch(/wordprocessingml/);
        expect(body.subarray(0, 2).toString()).toBe("PK"); // a .docx is a zip
      }
      expect(res.headers.get("content-disposition")).toMatch(
        /^attachment; filename="dark-(reading-test|answer-key|vocabulary-vi)\.(pdf|docx)"$/
      );
    }
    // The vocabulary in another language; an unknown language, file or format is refused.
    const fr = await fetch(local(`http://api.test/downloads/${revisionId}/vocabulary.pdf?language=fr`));
    expect([fr.status, fr.headers.get("content-disposition")]).toEqual([
      200,
      'attachment; filename="dark-vocabulary-fr.pdf"',
    ]);
    expect((await fetch(local(`http://api.test/downloads/${revisionId}/vocabulary.pdf?language=xx`))).status).toBe(400);
    expect((await fetch(local(`http://api.test/downloads/${revisionId}/script.pdf`))).status).toBe(404);
    expect((await fetch(local(`http://api.test/downloads/${revisionId}/reading-test.rtf`))).status).toBe(404);
  });

  it("lays out the Reading test like an IELTS paper, the answer key and the vocabulary", async () => {
    const lesson = (await publishedLesson(h.t.db, revisionId))!;
    expect(texts(readingTest(lesson).blocks)).toEqual([
      "title: The Vanishing Dark",
      "You should spend about 20 minutes on Questions 1–6, which are based on the Reading Passage below.",
      "A| More than 80 per cent of the world's population lives under artificial light.",
      "B| Roughly one in three of them died before dawn.",
      "C| That rhythm has been disrupted on an extraordinary scale.",
      "---",
      "heading: Questions 1–2",
      "Which paragraph contains the following information?",
      "Write the correct letter, A–C.",
      "1| an estimate of the people affected", // the options are only letters: no list
      "2| a solution",
      "heading: Question 3",
      "Do the following statements agree with the information given in the Reading Passage?",
      "TRUE  if the statement agrees with the information",
      "FALSE  if the statement contradicts the information",
      "NOT GIVEN  if there is no information on this",
      "3| Most insects survived until morning.",
      "heading: Questions 4–5",
      "Complete the summary below.",
      "Choose NO MORE THAN TWO WORDS from the passage for each answer.",
      "subheading: Reducing light pollution",
      "Light is directed (4) ………………… and lamps are cheap to (5) ………………….",
      "heading: Question 6",
      "Choose the correct letter, A, B or C.",
      "6| What did Marsh count?",
      "A| birds",
      "B| insects",
      "C| trees",
    ]);
    expect(texts(answerKey(lesson).blocks)).toEqual([
      "title: The Vanishing Dark – Answer key",
      "heading: Questions 1–2",
      "1| A",
      "2| C",
      "1. Paragraph A",
      "→ Khảo sát 2019 đưa ra con số ước tính hơn 80%.",
      "heading: Question 3",
      "3| NOT GIVEN",
      "heading: Questions 4–5",
      "4| downwards / downward",
      "5| run",
      "heading: Question 6",
      "6| B",
    ]);
    expect(texts(vocabulary(lesson, "vi").blocks)).toEqual([
      "title: The Vanishing Dark – Vocabulary",
      "subtitle: Meanings and translations in Vietnamese",
      "heading: Vocabulary",
      "1.| disrupt (v) /dɪsˈrʌpt/ – làm gián đoạn",
      "to stop something from continuing in its normal way",
      "Usage: disrupt + a cycle/routine/service",
      "Example: That rhythm has been disrupted on an extraordinary scale.",
      "→ Nhịp điệu đó đã bị phá vỡ ở quy mô phi thường.",
      "Synonyms:",
      "interrupt – neutral (làm gián đoạn tạm thời)",
      "Note: ❌ disruptt → ✅ disrupt",
      "heading: Paraphrase pairs",
      "2.| one in three of them died ↔ most insects survived – phần lớn sống sót (Q3)",
    ]);
    // Another language: the English parts only, until a sheet in that language is added.
    expect(texts(vocabulary(lesson, "fr").blocks)).toContain("1.| disrupt (v) /dɪsˈrʌpt/");
    expect(texts(vocabulary(lesson, "fr").blocks)).not.toContain("Note: ❌ disruptt → ✅ disrupt");
  });

  it("has no downloads for a draft, an older version or an archived lesson", async () => {
    expect((await h.gql(START, { id: localizationId }, owner())).errors).toBeUndefined();
    const next = await draft();
    expect((await fetch(local(`http://api.test/downloads/${next.id}/reading-test.pdf`))).status).toBe(404);
    expect((await h.gql(PUBLISH_NOW, { id: localizationId, v: next.lockVersion }, owner())).errors).toBeUndefined();
    expect(await publishedLesson(h.t.db, revisionId)).toBeNull();
    expect((await fetch(local(`http://api.test/downloads/${next.id}/reading-test.docx`))).status).toBe(200);
  });
});
