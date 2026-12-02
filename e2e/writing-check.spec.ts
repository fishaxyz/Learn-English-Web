import { expect, test } from "@playwright/test";
import { WEBSITE } from "./helpers";

// The Writing check (ADR 0026), version 1. The e2e stack runs the writing service with fixed fake answers
// (WRITING_PROVIDER=fake), so this never calls the language model.
test("a learner checks a sentence and sees its mistakes, explanations and better versions", async ({ page }) => {
  await page.goto(WEBSITE);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Writing" }).click();
  await expect(page.getByRole("heading", { name: "Check your sentence", level: 1 })).toBeVisible();

  // An example fills the box; the word count follows it.
  const box = page.getByLabel("Your sentence");
  await page.getByRole("button", { name: "Yesterday I go to the shop and buyed a apple." }).click();
  await expect(box).toHaveValue("Yesterday I go to the shop and buyed a apple.");
  await expect(page.getByText("10 / 40 words")).toBeVisible();
  await page.getByRole("button", { name: "Check", exact: true }).click();

  const result = page.getByRole("region", { name: "Result" });
  await expect(result.getByRole("heading", { name: "3 things to fix" })).toBeVisible({ timeout: 30_000 });
  await expect(result.getByText("Grammar · 3")).toBeVisible();
  await expect(result.getByText("Yesterday I went to the shop and bought an apple.", { exact: true })).toBeVisible();

  // Each mistake is marked on the learner's own words and explained; a mark picks its card.
  const mistakes = page.getByRole("list", { name: "Mistakes" });
  await expect(mistakes.getByRole("listitem")).toHaveCount(3);
  await expect(mistakes.getByText("Verb tense")).toBeVisible();
  await expect(mistakes.getByText("Use the past tense for finished actions.")).toBeVisible();
  await expect(mistakes.getByText("'Buy' is irregular: its past tense is 'bought'.")).toBeVisible();
  await result.getByRole("button", { name: "Grammar: Article or determiner (“a”)" }).click();
  await expect(mistakes.getByRole("button", { pressed: true })).toContainText("Use 'an' before a vowel sound.");

  // A natural and an academic way to say it.
  await expect(page.getByRole("article", { name: "Natural version" })).toContainText(
    "Yesterday I went to the shop and bought an apple, you know."
  );
  await expect(page.getByRole("article", { name: "Academic version" })).toContainText(
    "Academic writing is formal and precise."
  );

  // A word no English word list knows is flagged, with a spelling hint rather than a guess.
  await box.fill("The shopkeper was very nice.");
  await box.press("ControlOrMeta+Enter");
  await expect(result.getByRole("heading", { name: "1 thing to fix" })).toBeVisible({ timeout: 30_000 });
  await expect(mistakes.getByText("Check the spelling")).toBeVisible();

  // A correct sentence says so, and still gets both versions.
  await box.fill("She is a teacher.");
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(result.getByRole("heading", { name: "✅ No mistakes found" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("article", { name: "Academic version" })).toContainText("She is a teacher, as noted.");

  // One sentence at a time: more than 40 words can't be checked.
  await box.fill(Array(41).fill("word").join(" "));
  await expect(page.getByText("41 / 40 words: make it shorter, one sentence at a time.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Check", exact: true })).toBeDisabled();
});
