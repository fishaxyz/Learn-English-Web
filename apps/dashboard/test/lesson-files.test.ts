import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseQuestionFile } from "../lib/question-file";
import { parseScriptFile, scriptDocument } from "../lib/script-file";

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

describe("a script file", () => {
  it("reads the title, the summary and the paragraphs, letters beside them, keeping the bold keywords", () => {
    const read = parseScriptFile(fixture("vanishing-dark-reading.txt"));
    expect(read.title).toBe("The Vanishing Dark");
    expect(read.summary).toBe("How artificial light at night is reshaping the natural world");
    expect(read.paragraphs).toHaveLength(7);
    expect(read.paragraphs[0]).toMatch(/^For most of the Earth's history/);
    expect(read.paragraphs[0]).toContain("many species came to **rely on** darkness");
    const doc = scriptDocument(read.paragraphs);
    const bold = (doc.content ?? []).flatMap((p) =>
      (p.content ?? []).filter((t) => t.marks?.some((m) => m.type === "bold")).map((t) => t.text)
    );
    expect(bold.slice(0, 3)).toEqual(["rely on", "disrupted", "Only recently have"]);
    expect(bold).toContain("separate");
    expect(bold).toContain("from"); // "**separate** the effects … **from**": both parts
    // The text itself is unchanged (no marks left in it): read-along offsets still line up.
    expect(doc.content?.[0]?.content?.map((t) => t.text).join("")).not.toContain("*");
    expect(read.paragraphs[6]).toMatch(/^Public attitudes/);
  });

  it("reads a question under the title as the summary, and keeps bold paragraph letters beside them", () => {
    const read = parseScriptFile(
      [
        "Grief Beyond Our Species",
        "Do animals mourn their dead, or do we simply see ourselves in their behaviour?",
        "**A**   In the spring of 2011, marine biologists observed a female dolphin.",
        "**B** Part of the difficulty is that much of the evidence is **anecdotal**.",
      ].join("\n")
    );
    expect(read).toEqual({
      title: "Grief Beyond Our Species",
      summary: "Do animals mourn their dead, or do we simply see ourselves in their behaviour?",
      paragraphs: [
        "In the spring of 2011, marine biologists observed a female dolphin.",
        "Part of the difficulty is that much of the evidence is **anecdotal**.",
      ],
      labels: ["A", "B"],
      topics: [],
      level: null,
    });
  });

  it("reads a labelled file: Title, Topic, Summary and the Passage after its label", () => {
    // As a .docx with bold labels reads (bold kept as **…**).
    const read = parseScriptFile(
      [
        "**Title: Grief Beyond Our Species**",
        "**Topic:** Animal Behaviour, Science",
        "**Summary:** Scientists disagree about whether animals really grieve for their dead.",
        "**Level:** B2 (upper intermediate)",
        "**Passage:**",
        "**A**   In the spring of 2011, marine biologists observed a female dolphin. Accounts like this are **by no means** rare.",
        "**B**   Part of the difficulty is that much of the evidence is **anecdotal**.",
      ].join("\n")
    );
    expect(read).toEqual({
      title: "Grief Beyond Our Species",
      summary: "Scientists disagree about whether animals really grieve for their dead.",
      topics: ["Animal Behaviour", "Science"],
      level: "B2",
      paragraphs: [
        "In the spring of 2011, marine biologists observed a female dolphin. Accounts like this are **by no means** rare.",
        "Part of the difficulty is that much of the evidence is **anecdotal**.",
      ],
      labels: ["A", "B"],
    });
    // Only some labelled: the first line is still the title, and a question under it the summary.
    expect(
      parseScriptFile(
        "Grief Beyond Our Species\nTopic: Animal behaviour\nDo animals mourn their dead?\n**A**   In the spring of 2011, a dolphin…"
      )
    ).toEqual({
      title: "Grief Beyond Our Species",
      summary: "Do animals mourn their dead?",
      topics: ["Animal behaviour"],
      level: null,
      paragraphs: ["In the spring of 2011, a dolphin…"],
      labels: ["A"],
    });
    // "Content: …" on one line works too, and a paragraph starting "Text:" inside the passage stays a paragraph.
    expect(
      parseScriptFile("Title: Bees\nContent: Bees dance.\nText: a word that starts a paragraph.").paragraphs
    ).toEqual(["Bees dance.", "Text: a word that starts a paragraph."]);
  });

  it('keeps "[A] - " paragraph letters beside the paragraphs, for the circles and not the voice-over (ADR 0036)', () => {
    const read = parseScriptFile(
      [
        "Title: Guardians of the Language",
        "Passage:",
        "[A] - Almost every language community has produced defenders of its purity.",
        "[B] - Linguists are sceptical.",
        "**[C]** - Bold letters too.",
      ].join("\n")
    );
    expect(read.paragraphs).toEqual([
      "Almost every language community has produced defenders of its purity.",
      "Linguists are sceptical.",
      "Bold letters too.",
    ]);
    expect(read.labels).toEqual(["A", "B", "C"]);
    const doc = scriptDocument(read.paragraphs, read.labels);
    expect(doc.content?.map((p) => [p.attrs?.["label"], p.content?.[0]?.text])).toEqual([
      ["A", "Almost every language community has produced defenders of its purity."],
      ["B", "Linguists are sceptical."],
      ["C", "Bold letters too."],
    ]);
  });

  it("keeps plain paragraphs as they are, and a single line is a paragraph, not a title", () => {
    expect(parseScriptFile("A dog barked.\nB. The end came.\n")).toEqual({
      title: null,
      summary: null,
      paragraphs: ["A dog barked.", "The end came."],
      labels: [null, "B"],
      topics: [],
      level: null,
    });
    expect(parseScriptFile("Just one line").paragraphs).toEqual(["Just one line"]);
    const read = parseScriptFile("__Bold__ words and a lone ** mark.");
    expect(scriptDocument(read.paragraphs).content?.[0]?.content).toEqual([
      { type: "text", text: "Bold", marks: [{ type: "bold" }] },
      { type: "text", text: " words and a lone mark." },
    ]);
    const doc = scriptDocument(["One.", "Two."]);
    expect(doc.content?.map((p) => [p.type, p.content?.[0]?.text])).toEqual([
      ["paragraph", "One."],
      ["paragraph", "Two."],
    ]);
    expect(new Set(doc.content?.map((p) => p.attrs?.["id"])).size).toBe(2);
  });
});

describe("a questions file", () => {
  const { sets, problems } = parseQuestionFile(fixture("vanishing-dark-questions.txt"));

  it("reads each group as a set of its IELTS type, with answers from the key", () => {
    expect(problems).toEqual([]);
    expect(sets.map((s) => [s.title, s.questions.map((q) => q.type)])).toEqual([
      ["Questions 1–4", ["MATCHING"]],
      ["Questions 5–9", Array(5).fill("TRUE_FALSE_NOT_GIVEN")],
      ["Questions 10–13: Reducing light pollution", ["COMPLETION"]],
    ]);
    const matching = sets[0]!.questions[0]!;
    expect(matching).toMatchObject({
      variant: "INFORMATION",
      options: ["A", "B", "C", "D", "E", "F", "G"],
      answers: [5, 3, 0, 6], // F, D, A, G
      reuse: true,
    });
    expect(sets[0]!.instructions).toContain("Which paragraph contains the following information?");
    expect(sets[1]!.questions.map((q) => (q.type === "TRUE_FALSE_NOT_GIVEN" ? q.answer : null))).toEqual([
      "FALSE",
      "TRUE",
      "NOT_GIVEN",
      "NOT_GIVEN",
      "TRUE",
    ]);
    expect(sets[1]!.instructions).toBe(
      "Do the following statements agree with the information given in the Reading Passage?"
    );
  });

  it("turns a summary's gaps into answers, with other accepted spellings, and keeps the explanations", () => {
    const completion = sets[2]!.questions[0]!;
    expect(completion).toMatchObject({ variant: "SUMMARY", wordLimit: 2 });
    const text = completion.type === "COMPLETION" ? completion.text : "";
    expect(text).toContain("light is directed [downwards|downward] instead");
    expect(text).toContain("Changing the [colour|color] of light");
    expect(text).toContain("cheap to [run], they");
    expect(text).toMatch(/increase their \[safety\]\.$/);
    expect(sets[1]!.questions[1]!.explanation).toBe(
      "Paragraph B\nroughly one in three of them died before dawn ↔ most insects … survived until morning\n→ 1/3 chết nghĩa là khoảng 2/3 – tức phần lớn – sống sót đến sáng."
    );
    expect(completion.explanation).toMatch(/^10\. Paragraph F\n/);
  });

  it("reads multiple choice and short answers, and says what it couldn't read", () => {
    const read = parseQuestionFile(
      [
        "Questions 1–2",
        "Choose the correct letter, A, B, C or D.",
        "1  What did Marsh count?",
        "A birds",
        "B insects",
        "C trees",
        "2  Why are LEDs left on?",
        "A they are cheap to run",
        "B they are bright",
        "Questions 3",
        "Answer the question below. Choose NO MORE THAN THREE WORDS from the passage.",
        "3  What hormone controls sleep?",
        "Questions 4–5",
        "Label the diagram below.",
        "ANSWER KEY",
        "1. B",
        "2. A",
      ].join("\n")
    );
    expect(read.sets.map((s) => s.questions.map((q) => q.type))).toEqual([
      ["SINGLE_CHOICE", "SINGLE_CHOICE"],
      ["SHORT_ANSWER"],
    ]);
    expect(read.sets[0]!.questions[0]).toMatchObject({ options: ["birds", "insects", "trees"], correct: 1 });
    expect(read.problems).toEqual([
      "Question 3 has no answer in the answer key.",
      "Questions 4–5: the question type couldn't be told from the instructions; add them by hand.",
    ]);
  });

  it('reads an answer key written on one line: "8. sheep – [B] evidence", the explanation under it', () => {
    const read = parseQuestionFile(
      [
        "Questions 1–2",
        "Do the following statements agree with the information given in the Reading Passage?",
        "TRUE if the statement agrees with the information",
        "FALSE if the statement contradicts the information",
        "NOT GIVEN if there is no information on this",
        "1. The pencil was created by a single inventor.",
        "2. Some mine workers were caught taking graphite home.",
        "Questions 3–4",
        "Complete the sentences below.",
        "Choose NO MORE THAN TWO WORDS from the passage for each answer.",
        "3. Farmers used graphite to put marks on their __________.",
        "4. Graphite sticks were covered in string or __________.",
        "Answer key",
        '1. FALSE – [A] "many small improvements, not one invention" ↔ "created by a single inventor"',
        "→ Nhiều cải tiến nhỏ, không phải một người phát minh.",
        '2. NOT GIVEN – [C] "workers were searched" ↔ "caught taking graphite home"',
        "→ Chỉ nói bị khám xét.",
        '3. sheep – [B] "Farmers soon began using it to mark their sheep" ↔ "put marks on their …"',
        "→ Nông dân dùng than chì để đánh dấu cừu.",
        '4. sheepskin — [D] "wrapped in string or sheepskin" ↔ "covered in string or …"',
      ].join("\n")
    );
    expect(read.problems).toEqual([]);
    const [judged, completion] = read.sets;
    // The answers alone: before this, the whole line was taken as the answer (and every statement became TRUE).
    expect(judged?.questions).toMatchObject([
      { type: "TRUE_FALSE_NOT_GIVEN", answer: "FALSE" },
      { type: "TRUE_FALSE_NOT_GIVEN", answer: "NOT_GIVEN" },
    ]);
    // Sentence completion: each numbered sentence is its own question.
    expect(completion?.questions).toMatchObject([
      {
        type: "COMPLETION",
        variant: "SENTENCE",
        wordLimit: 2,
        text: "Farmers used graphite to put marks on their [sheep].",
      },
      {
        type: "COMPLETION",
        variant: "SENTENCE",
        wordLimit: 2,
        text: "Graphite sticks were covered in string or [sheepskin].",
      },
    ]);
    // Where and why stay in the explanation: the paragraph, the evidence, then the note under it.
    expect(judged?.questions[0]?.explanation).toBe(
      'Paragraph A\n"many small improvements, not one invention" ↔ "created by a single inventor"\n→ Nhiều cải tiến nhỏ, không phải một người phát minh.'
    );
  });

  it('reads an answer key with the answer alone and an "Explain:" line under it', () => {
    const read = parseQuestionFile(
      [
        "The Long Journey of the Pencil",
        "Questions 1–2",
        "Do the following statements agree with the information given in the Reading Passage?",
        "Write",
        "TRUE if the statement agrees with the information",
        "FALSE if the statement contradicts the information",
        "NOT GIVEN if there is no information on this",
        "1. The pencil was created by a single inventor.",
        "2. Some mine workers were caught taking graphite home.",
        "Questions 3–4",
        "Complete the sentences below.",
        "Choose NO MORE THAN TWO WORDS from the passage for each answer.",
        "3. Farmers in Borrowdale used graphite to put marks on their __________.",
        "4. According to Dr Saleh, handwriting may help children remember new words better than __________.",
        "ANSWER KEY",
        "1. FALSE",
        'Explain: [A] "the result of almost five hundred years of small improvements, rather than one great invention" ↔ "created by a single inventor" – Bút chì là kết quả của nhiều cải tiến nhỏ, không phải do một người phát minh ra.',
        "2. NOT GIVEN",
        "Explain: [C] Bài chỉ nói công nhân bị khám xét để ngăn họ lấy trộm, không nói có ai bị bắt quả tang.",
        "3. sheep",
        'Explain: [B] "Farmers soon began using it to mark their sheep" ↔ "put marks on their" – Nông dân dùng than chì để đánh dấu cừu.',
        "4. typing",
        'Explain: [F] "remember new words better when writing by hand than by typing" ↔ "handwriting may help children remember new words better than" – Viết tay giúp trẻ nhớ từ mới tốt hơn gõ phím.',
      ].join("\n")
    );
    expect(read.problems).toEqual([]);
    const [judged, completion] = read.sets;
    expect(judged?.questions).toMatchObject([
      { type: "TRUE_FALSE_NOT_GIVEN", answer: "FALSE" },
      { type: "TRUE_FALSE_NOT_GIVEN", answer: "NOT_GIVEN" },
    ]);
    expect(completion?.questions).toMatchObject([
      { type: "COMPLETION", wordLimit: 2, text: "Farmers in Borrowdale used graphite to put marks on their [sheep]." },
      {
        type: "COMPLETION",
        wordLimit: 2,
        text: "According to Dr Saleh, handwriting may help children remember new words better than [typing].",
      },
    ]);
    // The label goes; the paragraph, the evidence and the explanation each get a line.
    expect(judged?.questions[0]?.explanation).toBe(
      'Paragraph A\n"the result of almost five hundred years of small improvements, rather than one great invention" ↔ "created by a single inventor"\n→ Bút chì là kết quả của nhiều cải tiến nhỏ, không phải do một người phát minh ra.'
    );
    // Without evidence, the explanation stays as written.
    expect(judged?.questions[1]?.explanation).toBe(
      "Paragraph C\nBài chỉ nói công nhân bị khám xét để ngăn họ lấy trộm, không nói có ai bị bắt quả tang."
    );
    // Each sentence keeps its own explanation.
    expect(completion?.questions[0]?.explanation).toBe(
      'Paragraph B\n"Farmers soon began using it to mark their sheep" ↔ "put marks on their"\n→ Nông dân dùng than chì để đánh dấu cừu.'
    );
  });
});
