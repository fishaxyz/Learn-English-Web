import { describe, expect, it } from "vitest";
import { titleCase } from "../lib/readings";

describe("titleCase", () => {
  it("starts every word with a capital", () => {
    expect(titleCase("scientific calculation rather than as prophecies.")).toBe(
      "Scientific Calculation Rather Than As Prophecies."
    );
    expect(titleCase("02 Reading the Sky")).toBe("02 Reading The Sky");
  });
  it("calms down words typed in capitals and keeps mixed-case names", () => {
    expect(titleCase("THE VANISHING DARK")).toBe("The Vanishing Dark");
    expect(titleCase("In Britain, the leading figure was Robert FitzRoy")).toBe(
      "In Britain, The Leading Figure Was Robert FitzRoy"
    );
  });
  it("handles quotes, accents and spacing", () => {
    expect(titleCase("“école” and  (naïve) ideas")).toBe("“École” And  (Naïve) Ideas");
    expect(titleCase("")).toBe("");
  });
});
