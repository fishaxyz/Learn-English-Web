import { describe, expect, it } from "vitest";
import { splitLabel } from "../src/paragraph-label";

describe("paragraph labels", () => {
  it("reads the letter and the text after it", () => {
    expect(splitLabel("[A] - Almost every language")).toEqual({ label: "A", rest: "Almost every language", length: 6 });
    expect(splitLabel("[B]: Insects are")).toMatchObject({ label: "B", rest: "Insects are" });
    expect(splitLabel("[C] Lamps")).toMatchObject({ label: "C", rest: "Lamps" });
    expect(splitLabel("[D]–Owls")).toMatchObject({ label: "D", rest: "Owls" });
    expect(splitLabel("E  For most of the Earth's history")).toMatchObject({
      label: "E",
      rest: "For most of the Earth's history",
    });
    expect(splitLabel("F\tBirds")).toMatchObject({ label: "F", rest: "Birds" });
    expect(splitLabel("G - Birds")).toMatchObject({ label: "G", rest: "Birds" });
  });

  it("leaves ordinary sentences alone", () => {
    for (const text of ["A bird sang.", "I think so.", "[a] - lower case", "[A] - ", "AB  Two letters", "[AB] - no"]) {
      expect(splitLabel(text)).toEqual({ label: null, rest: text, length: 0 });
    }
  });
});
