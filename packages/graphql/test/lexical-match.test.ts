import { describe, expect, it } from "vitest";
import { codePointOffset, findLexicalSpans, isInText, lexicalPattern } from "../src/lexical-match";

/** The highlighted words of one item in one sentence. */
function found(item: string, text: string) {
  const spans = findLexicalSpans([{ blockId: "b", text }], [{ id: "i", text: item }]).get("b") ?? [];
  return spans.map((s) => text.slice(s.start, s.end));
}

describe("lexical items in the text", () => {
  it("finds a word in its other forms", () => {
    expect(found("disrupt", "Lights disrupted the insects.")).toEqual(["disrupted"]);
    expect(found("navigate", "Moths navigating by the moon.")).toEqual(["navigating"]);
    expect(found("rely on", "Birds have little to rely on at night.")).toEqual(["rely on"]);
    expect(found("migratory", "Many migratory birds fly at night.")).toEqual(["migratory"]);
    expect(found("obstacle", "Glass towers are obstacles.")).toEqual(["obstacles"]);
    expect(found("draw firm conclusions", "Scientists drew firm conclusions.")).toEqual(["drew firm conclusions"]);
    expect(found("be vulnerable to", "Young turtles are vulnerable to light.")).toEqual(["are vulnerable to"]);
    expect(found("exaggerate", "The danger was exaggerated.")).toEqual(["exaggerated"]);
    expect(found("bury", "They buried their dead.")).toEqual(["buried"]);
  });

  it("doesn't find a word inside another", () => {
    expect(found("adopt", "The adoptive parents.")).toEqual([]);
    expect(found("art", "A smart start.")).toEqual([]);
  });

  it("reads placeholders as any few words, highlighting the fixed parts", () => {
    expect(found("separate A from B", "It's hard to separate light from noise.")).toEqual(["separate", "from"]);
    expect(found("As + sb + puts it, '...'", "As one ecologist puts it, 'the night is shrinking'.")).toEqual([
      "As",
      "puts it",
    ]);
    expect(found("Only recently have + S + V3", "Only recently have scientists measured it.")).toEqual([
      "Only recently have",
    ]);
    expect(
      found(
        "the very fact that + clause + makes sth worth V-ing",
        "The very fact that it is cheap makes the change worth trying."
      )
    ).toEqual(["The very fact that", "makes", "worth"]);
  });

  it("keeps placeholders within one sentence", () => {
    expect(found("separate A from B", "We separate them. Help came from far away.")).toEqual([]);
  });

  it("reads one's, alternatives, hyphens and curly quotes", () => {
    expect(found("lose one's way", "The birds lost their way.")).toEqual(["lost their way"]);
    expect(found("a cycle/routine", "It breaks a routine.")).toEqual(["a routine"]);
    expect(found("far-reaching consequences", "with far reaching consequences")).toEqual(["far reaching consequences"]);
    expect(found("the world's population", "the world’s population")).toEqual(["the world’s population"]);
  });

  it("ignores the sheet's notes in brackets", () => {
    expect(found("switch off (phr v)", "They switched off the lights.")).toEqual(["switched off"]);
  });

  it("highlights each item once, longer ones first, without overlaps", () => {
    const blocks = [
      { blockId: "a", text: "Light pollution is only the tip of the iceberg." },
      { blockId: "b", text: "An iceberg melts. Another iceberg." },
    ];
    const spans = findLexicalSpans(blocks, [
      { id: "ice", text: "iceberg" },
      { id: "tip", text: "the tip of the iceberg" },
    ]);
    expect(spans.get("a")).toEqual([{ id: "tip", start: 24, end: 46 }]);
    expect(spans.get("b")).toEqual([{ id: "ice", start: 3, end: 10 }]);
  });

  it("lets paraphrases cover other items", () => {
    const text = "Accounts like this are by no means rare.";
    const spans = findLexicalSpans(
      [{ blockId: "b", text }],
      [
        { id: "p", text: "by no means rare", overlaps: true },
        { id: "c", text: "by no means" },
      ]
    ).get("b");
    expect(spans?.map((s) => [s.id, text.slice(s.start, s.end)])).toEqual([
      ["p", "by no means rare"],
      ["c", "by no means"],
    ]);
  });

  it("reads gaps across a semicolon, and choices of placeholders", () => {
    expect(
      found(
        "It is one thing to …; it is quite another to …",
        "It is one thing to claim that a baboon grieves; it is quite another to suggest it understands death."
      )
    ).toEqual(["It is one thing to", "it is quite another to"]);
    expect(found("Far from being + noun/adj, S + V", "Far from being a purely academic quarrel, it matters.")).toEqual([
      "Far from being",
    ]);
  });

  it("has nothing to find in a pattern without words", () => {
    expect(lexicalPattern("S + V + O")).toBeNull();
    expect(found("S + V + O", "Birds eat seeds.")).toEqual([]);
  });

  it("checks whether an item is in a text", () => {
    const blocks = [{ blockId: "a", text: "Habitat loss remains the main threat." }];
    expect(isInText("habitat loss", blocks)).toBe(true);
    expect(isInText("climate change", blocks)).toBe(false);
  });

  it("counts code points for the website", () => {
    expect(codePointOffset("😀 bird", 3)).toBe(2);
  });
});
