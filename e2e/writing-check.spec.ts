import { expect, test } from "@playwright/test";
import { WEBSITE } from "./helpers";

// The Writing check (ADR 0026). The e2e stack runs the writing service with fixed fake answers and questions
// (WRITING_PROVIDER=fake), so this never calls the language model.

test("a learner answers a question and sees whether it answers it, with mistakes and better versions", async ({
  page,
}) => {
  await page.goto(WEBSITE);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Writing" }).click();
  await expect(page.getByRole("heading", { name: "Practise your writing", level: 1 })).toBeVisible();

  // Answer a question is the first mode: pick a level, get a question.
  await expect(page.getByRole("tab", { name: /Answer a question/ })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("radiogroup", { name: "Level" }).getByRole("radio", { name: "A2" }).click();
  await page.getByRole("button", { name: "Get a question" }).click();
  const question = page.getByTestId("writing-question");
  await expect(question).toHaveText("What do you usually eat for breakfast?");

  // No ideas? Hints are folded away until the learner opens them.
  const hints = page.getByRole("group").filter({ hasText: "Need ideas? Show hints" });
  await expect(hints.getByText("Ideas to think about")).toBeHidden();
  await hints.getByText("Need ideas? Show hints").click();
  await expect(hints.getByText("Ideas to think about")).toBeVisible({ timeout: 30_000 });
  await expect(hints.getByText("Who is with you?")).toBeVisible();
  await expect(hints.getByRole("list", { name: "Useful words" }).getByRole("listitem")).toHaveCount(3);
  await expect(hints.getByText("“I usually...”")).toBeVisible();

  // A few sentences: more than one sentence fits, up to 80 words.
  const answer = page.getByLabel("Your answer");
  await answer.fill("I usually eat bread for breakfast. Yesterday I go to a cafe and buyed a egg.");
  await expect(page.getByText("16 / 80 words")).toBeVisible();
  await page.getByRole("button", { name: "Check", exact: true }).click();

  const result = page.getByRole("region", { name: "Result" });
  const verdict = result.getByLabel("Does it answer the question?");
  await expect(verdict.getByRole("heading", { name: "Answers the question" })).toBeVisible({ timeout: 30_000 });
  await expect(verdict).toContainText("You answer the question clearly.");
  await expect(result.getByRole("heading", { name: "3 things to fix" })).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Mistakes" }).getByText("Use the past tense for finished actions.")
  ).toBeVisible();
  await expect(page.getByRole("article", { name: "Academic version" })).toContainText("as noted.");

  // An answer about something else is called out.
  await answer.fill("My cat is black and very lazy.");
  await answer.press("ControlOrMeta+Enter");
  await expect(verdict.getByRole("heading", { name: "Doesn't answer the question" })).toBeVisible({
    timeout: 30_000,
  });
  await expect(verdict).toContainText("Your answer is about something else.");

  // A new question starts a fresh answer.
  await page.getByRole("button", { name: "↻ New question" }).click();
  await expect(question).toHaveText("What did you do last weekend?");
  await expect(hints.getByText("Ideas to think about")).toBeHidden(); // a new question folds its hints again
  await expect(page.getByLabel("Your answer")).toHaveValue("");
  await expect(result).toHaveCount(0);

  // Answers stop at 80 words.
  await page.getByLabel("Your answer").fill(Array(81).fill("word").join(" "));
  await expect(page.getByText("81 / 80 words: make it shorter.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Check", exact: true })).toBeDisabled();
});

test("a learner checks one sentence in free writing, and the mode is kept in the address", async ({ page }) => {
  await page.goto(`${WEBSITE}/writing`);
  await page.getByRole("tab", { name: /Free writing/ }).click();
  await expect(page).toHaveURL(/mode=free/);

  // An example fills the box; the word count follows it.
  const box = page.getByLabel("Your sentence");
  await page.getByRole("button", { name: "Yesterday I go to the shop and buyed a apple." }).click();
  await expect(box).toHaveValue("Yesterday I go to the shop and buyed a apple.");
  await expect(page.getByText("10 / 40 words")).toBeVisible();
  await page.getByRole("button", { name: "Check", exact: true }).click();

  const panel = page.getByRole("tabpanel", { name: /Free writing/ });
  const result = panel.getByRole("region", { name: "Result" });
  await expect(result.getByRole("heading", { name: "3 things to fix" })).toBeVisible({ timeout: 30_000 });
  await expect(result.getByLabel("Does it answer the question?")).toHaveCount(0); // no question, no verdict
  await expect(result.getByText("Grammar · 3")).toBeVisible();
  await expect(result.getByText("Yesterday I went to the shop and bought an apple.", { exact: true })).toBeVisible();

  // Marked on paper like a teacher's red pen: each mistake is numbered, its fix written above it, and explained
  // in a numbered note in the margin; the teacher signs off with a comment.
  const mistakes = panel.getByRole("list", { name: "Mistakes" });
  await expect(mistakes.getByRole("listitem")).toHaveCount(3);
  await expect(mistakes.getByText("Verb tense")).toBeVisible();
  await expect(mistakes.getByText("'Buy' is irregular: its past tense is 'bought'.")).toBeVisible();
  const mark = result.getByRole("button", { name: "1. Grammar: Verb tense (“go”)" });
  await expect(mark.locator("xpath=..").locator("[data-fix]")).toHaveText("went");
  await expect(result.getByTestId("teacher-comment")).toHaveText("Good try! Check your verbs.");
  // Pointing at a mark lights up its note (and the other way round); a click keeps it lit.
  const lit = mistakes.locator('[aria-current="true"]');
  await expect(lit).toHaveCount(0);
  await mark.hover();
  await expect(lit).toContainText("Use the past tense for finished actions.");
  await mistakes.getByRole("button", { name: /'Buy' is irregular/ }).hover();
  await expect(lit).toContainText("'Buy' is irregular");
  await result.getByRole("button", { name: "3. Grammar: Article or determiner (“a”)" }).click();
  await page.mouse.move(0, 0);
  await expect(lit).toContainText("Use 'an' before a vowel sound.");
  await expect(panel.getByRole("article", { name: "Natural version" })).toContainText(
    "Yesterday I went to the shop and bought an apple, you know."
  );

  // A word no English word list knows is flagged, with a spelling hint rather than a guess.
  await box.fill("The shopkeper was very nice.");
  await box.press("ControlOrMeta+Enter");
  await expect(result.getByRole("heading", { name: "1 thing to fix" })).toBeVisible({ timeout: 30_000 });
  await expect(mistakes.getByText("Check the spelling")).toBeVisible();

  // A correct sentence says so, and still gets both versions.
  await box.fill("She is a teacher.");
  await panel.getByRole("button", { name: "Check", exact: true }).click();
  await expect(result.getByRole("heading", { name: "✅ No mistakes found" })).toBeVisible({ timeout: 30_000 });
  await expect(result.getByTestId("teacher-comment")).toContainText("Excellent work!");

  // One sentence at a time: more than 40 words can't be checked.
  await box.fill(Array(41).fill("word").join(" "));
  await expect(page.getByText("41 / 40 words: make it shorter, one sentence at a time.")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Check", exact: true })).toBeDisabled();

  // The mode is remembered by the address, and switching keeps each mode's work.
  await page.reload();
  await expect(page.getByRole("tab", { name: /Free writing/ })).toHaveAttribute("aria-selected", "true");
  await page.getByLabel("Your sentence").fill("Kept here.");
  await page.getByRole("tab", { name: /Answer a question/ }).click();
  await page.getByRole("tab", { name: /Free writing/ }).click();
  await expect(page.getByLabel("Your sentence")).toHaveValue("Kept here.");
});
