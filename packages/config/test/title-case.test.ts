import { describe, expect, it } from "vitest";
import { titleCase } from "../src/title-case";

describe("lesson titles", () => {
  it("capitalise each main word, small words in lower case unless first or last", () => {
    expect(titleCase("THE VANISHING DARK")).toBe("The Vanishing Dark");
    expect(titleCase("the rise of the machines")).toBe("The Rise of the Machines");
    expect(titleCase("a day in the life")).toBe("A Day in the Life");
    expect(titleCase("what are you looking at")).toBe("What Are You Looking At");
    expect(titleCase("morning routines")).toBe("Morning Routines");
  });

  it("keep acronyms and words cased on purpose in a mixed title", () => {
    expect(titleCase("IELTS reading tips")).toBe("IELTS Reading Tips");
    expect(titleCase("life with an iPhone")).toBe("Life with an iPhone");
    expect(titleCase("dinner at McDonald's")).toBe("Dinner at McDonald's");
  });

  it("handle hyphens, quotes and numbers", () => {
    expect(titleCase("long-term effects of light")).toBe("Long-Term Effects of Light");
    expect(titleCase("“why sleep matters”")).toBe("“Why Sleep Matters”");
    expect(titleCase("10 ways to learn")).toBe("10 Ways to Learn");
    expect(titleCase("  ")).toBe("  ");
  });

  it("keep Vietnamese and other letters", () => {
    expect(titleCase("đường về nhà")).toBe("Đường Về Nhà");
  });
});
