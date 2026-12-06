import { describe, expect, it } from "vitest";
import { guessFromName, hintsText, parseHints, parsePack } from "../lib/speaking-pack";

// The pack format (ADR 0042, update): as the owner's IELTS Speaking packs write it.
const PACK = `[Question 1] - Do you work or are you a student?
[Hints]:
Ideas to think about:
- Do I work, study, or do both?
- What is my job or my subject?
You could start with: "I'm a student. I'm studying ... at ..." – Tôi là sinh viên. Tôi đang học ... tại ...
Useful words and phrases:
- work full-time – làm việc toàn thời gian
- in my second year – đang học năm thứ hai
Impressive sentence structures:
- I hope to + verb: "In the future, I hope to work as a programmer." – Trong tương lai, tôi hy vọng được làm lập trình viên.
[Samples 1]:
[Natural]: I'm a student. I study information technology.
[Academic]: I am a university student.
[Samples 2]:
[Natural]: I work full-time.
[Academic]: I work full-time as a sales assistant.

[Question 2] - What do you like about your hometown?
[Hints]:
Ideas to think about:
- What are the people like in my hometown?
[Samples 1]:
[Natural]: I really like the people.
[Academic]: What I like most about my hometown is the people.
`;

describe("speaking question packs", () => {
  it("reads each question with its hints and sets of sample answers", () => {
    const { questions, problems } = parsePack(PACK);
    expect(problems).toEqual([]);
    expect(questions.map((q) => q.text)).toEqual([
      "Do you work or are you a student?",
      "What do you like about your hometown?",
    ]);
    const [first] = questions;
    expect(first?.hints).toEqual({
      ideas: ["Do I work, study, or do both?", "What is my job or my subject?"],
      start: {
        text: "I'm a student. I'm studying ... at ...",
        translation: "Tôi là sinh viên. Tôi đang học ... tại ...",
      },
      words: [
        { text: "work full-time", translation: "làm việc toàn thời gian" },
        { text: "in my second year", translation: "đang học năm thứ hai" },
      ],
      structures: [
        {
          pattern: "I hope to + verb",
          example: "In the future, I hope to work as a programmer.",
          translation: "Trong tương lai, tôi hy vọng được làm lập trình viên.",
        },
      ],
    });
    expect(first?.samples).toEqual([
      {
        natural: { text: "I'm a student. I study information technology.", note: "" },
        academic: { text: "I am a university student.", note: "" },
      },
      {
        natural: { text: "I work full-time.", note: "" },
        academic: { text: "I work full-time as a sales assistant.", note: "" },
      },
    ]);
    expect(questions[1]?.samples).toHaveLength(1);
  });

  it("reads a Word copy too, whose bullets are lost", () => {
    const { questions } = parsePack(PACK.replace(/^- /gm, ""));
    expect(questions[0]?.hints?.ideas).toHaveLength(2);
    expect(questions[0]?.hints?.words[0]).toEqual({ text: "work full-time", translation: "làm việc toàn thời gian" });
  });

  it("says what's wrong, and keeps a part 2 card's prompts", () => {
    const { questions, problems } = parsePack(
      "[Question 1] - Describe a park you like.\nYou should say:\n- where it is\n- what you do there\n[Samples 1]:\n[Natural]: It's near my home.\n"
    );
    expect(questions[0]?.prompts).toEqual(["where it is", "what you do there"]);
    expect(questions[0]?.samples).toEqual([]);
    expect(problems).toEqual(["Question 1, Samples 1: needs both a [Natural] and an [Academic] answer."]);
    expect(parsePack("Just some text").problems[0]).toMatch(/No questions found/);
  });

  it("edits hints as text and back", () => {
    const hints = parsePack(PACK).questions[0]?.hints;
    expect(parseHints(hintsText(hints))).toEqual(hints);
    expect(parseHints("")).toBeNull();
  });

  it("guesses the level and part from the file name", () => {
    expect(guessFromName("IELTS-Speaking_Band5.0_Part1_5Q_2026-12-06.txt")).toEqual({ level: "B1", part: 1 });
    expect(guessFromName("Band7_Part3.docx")).toEqual({ level: "C1", part: 3 });
    expect(guessFromName("speaking B2 part 2.txt")).toEqual({ level: "B2", part: 2 });
    expect(guessFromName("pack.txt")).toEqual({ level: null, part: null });
  });
});

describe("pack files", () => {
  it("reads a Word document saved under a .txt name as Word", async () => {
    const { readPackFile } = await import("../lib/speaking-pack");
    const text = new TextEncoder().encode("[Question 1] - Hi?");
    const file = (name: string, bytes: Uint8Array) => ({
      name,
      size: bytes.length,
      arrayBuffer: async () => bytes.buffer as ArrayBuffer,
    });
    expect(await readPackFile(file("pack.txt", text))).toBe("[Question 1] - Hi?");
    await expect(readPackFile(file("pack.txt", new Uint8Array([0x50, 0x4b, 3, 4])))).rejects.toThrow();
    await expect(readPackFile(file("pack.pdf", text))).rejects.toThrow("Choose a .txt or .docx file.");
  });
});
