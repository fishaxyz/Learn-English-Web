import { expect, test } from "@playwright/test";
import { WEBSITE } from "./helpers";

// The Writing check (ADR 0026). The e2e stack runs the writing service with fixed fake answers, questions and
// hints (WRITING_PROVIDER=fake), so this never calls the language model.

test("a learner answers a question in paragraphs, with translated hints, marks, a verdict and better versions", async ({
  page,
}) => {
  // Hints come in the learner's Reading language (here French).
  await page.addInitScript(() =>
    window.localStorage.setItem("learn-english-web:reading-prefs", JSON.stringify({ language: "fr" }))
  );
  await page.goto(WEBSITE);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Writing" }).click();
  await expect(page.getByRole("heading", { name: "Practise your writing", level: 1 })).toBeVisible();

  // Answer a question is the first mode: pick a level, get a question.
  await expect(page.getByRole("tab", { name: /Answer a question/ })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("radiogroup", { name: "Level" }).getByRole("radio", { name: "A2" }).click();
  await page.getByRole("button", { name: "Get a question" }).click();
  const question = page.getByTestId("writing-question");
  // The fake takes turns between two questions a level; ask again until it's the breakfast one.
  await expect(question).toHaveText(/What do you usually eat for breakfast\?|What did you do last weekend\?/);
  if ((await question.textContent()) !== "What do you usually eat for breakfast?") {
    await page.getByRole("button", { name: "↻ New question" }).click();
  }
  await expect(question).toHaveText("What do you usually eat for breakfast?");

  // No ideas? Hints are folded away until opened: ideas, words and structures with translations, a starter.
  const hints = page.getByRole("group").filter({ hasText: "Need ideas? Show hints" });
  await expect(hints.getByText("with French")).toBeVisible();
  await expect(hints.getByText("Ideas to think about")).toBeHidden();
  await hints.getByText("Need ideas? Show hints").click();
  await expect(hints.getByText("Ideas to think about")).toBeVisible({ timeout: 30_000 });
  await expect(hints.getByText("Who is with you?")).toBeVisible();
  const usefulWords = hints.getByRole("list", { name: "Useful words" }).getByRole("listitem");
  await expect(usefulWords).toHaveCount(3);
  await expect(usefulWords.first()).toContainText("usually");
  await expect(usefulWords.first()).toContainText("[FR] usually");
  const structures = hints.getByRole("list", { name: "Sentence structures" }).getByRole("listitem");
  await expect(structures).toHaveCount(2);
  await expect(structures.first()).toContainText("What I enjoy most is ...");
  await expect(structures.first()).toContainText("What I enjoy most is a quiet breakfast.");
  await expect(hints.getByText("“I usually...”")).toBeVisible();
  await expect(hints.getByText("[FR] I usually...")).toBeVisible();

  // Two paragraphs: each is checked and marked in turn, then the whole answer is reviewed.
  const answer = page.getByLabel("Your answer");
  await answer.fill("I usually eat bread for breakfast.\n\nYesterday I go to a cafe and buyed a egg.");
  await expect(page.getByText("16 / 300 words")).toBeVisible();
  await page.getByRole("button", { name: "Check", exact: true }).click();

  const result = page.getByRole("region", { name: "Result" });
  await expect(result.getByRole("heading", { name: "3 things to fix", exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(result.locator('p[data-status="done"]')).toHaveCount(2);
  const verdict = result.getByLabel("Does it answer the question?");
  await expect(verdict.getByRole("heading", { name: "Answers the question" })).toBeVisible({ timeout: 30_000 });
  await expect(verdict).toContainText("You answer the question clearly.");
  await expect(result.getByTestId("teacher-comment")).toHaveText("Good try! Check your verbs.");
  const mistakes = result.getByRole("list", { name: "Mistakes" });
  await expect(mistakes.getByRole("listitem")).toHaveCount(3);
  await expect(mistakes.getByText("Use the past tense for finished actions.")).toBeVisible();
  // Marks are numbered through the whole answer: the second paragraph's first mark is 1 (the first has none).
  await expect(result.getByRole("button", { name: "1. Grammar: Verb tense (“go”)" })).toBeVisible();

  // Natural and academic versions, a paragraph at a time, only when asked.
  const better = result.getByRole("region", { name: "Better versions" });
  await expect(better.getByRole("article")).toHaveCount(0);
  await better.getByRole("button", { name: "✨ Show natural & academic versions of paragraph 2" }).click();
  await expect(better.getByRole("article", { name: "Academic version" })).toContainText(
    "Yesterday I went to a cafe and bought an egg, as noted."
  );
  await expect(better.getByRole("button", { name: /of paragraph 1/ })).toBeVisible();

  // An answer about something else is called out.
  await answer.fill("My cat is black and very lazy.");
  await answer.press("ControlOrMeta+Enter");
  await expect(verdict.getByRole("heading", { name: "Doesn't answer the question" })).toBeVisible({
    timeout: 30_000,
  });
  await expect(verdict).toContainText("Your answer is about something else.");

  // A new question starts a fresh answer, with its hints folded again.
  await page.getByRole("button", { name: "↻ New question" }).click();
  await expect(question).toHaveText("What did you do last weekend?");
  await expect(page.getByLabel("Your answer")).toHaveValue("");
  await expect(result).toHaveCount(0);
  await expect(hints.getByText("Ideas to think about")).toBeHidden();

  // Answers stop at 300 words.
  await page.getByLabel("Your answer").fill(Array(301).fill("word").join(" "));
  await expect(page.getByText("301 / 300 words: make it shorter.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Check", exact: true })).toBeDisabled();
});

test("a learner checks free writing marked like homework, and the mode is kept in the address", async ({ page }) => {
  await page.goto(`${WEBSITE}/writing`);
  await page.getByRole("tab", { name: /Free writing/ }).click();
  await expect(page).toHaveURL(/mode=free/);

  // An example fills the box; the word count follows it.
  const box = page.getByLabel("Your writing");
  await page.getByRole("button", { name: "Yesterday I go to the shop and buyed a apple." }).click();
  await expect(box).toHaveValue("Yesterday I go to the shop and buyed a apple.");
  await expect(page.getByText("10 / 300 words")).toBeVisible();
  await page.getByRole("button", { name: "Check", exact: true }).click();

  const panel = page.getByRole("tabpanel", { name: /Free writing/ });
  const result = panel.getByRole("region", { name: "Result" });
  await expect(result.getByRole("heading", { name: "3 things to fix", exact: true })).toBeVisible({ timeout: 30_000 });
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

  // One paragraph: one button for its better versions.
  await result.getByRole("button", { name: "✨ Show natural & academic versions", exact: true }).click();
  await expect(result.getByRole("article", { name: "Natural version" })).toContainText(
    "Yesterday I went to the shop and bought an apple, you know."
  );

  // A word no English word list knows is flagged, with a spelling hint rather than a guess.
  await box.fill("The shopkeper was very nice.");
  await box.press("ControlOrMeta+Enter");
  await expect(result.getByRole("heading", { name: "1 thing to fix", exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(mistakes.getByText("Check the spelling")).toBeVisible();

  // A correct text says so, with the teacher's praise and a stamp.
  await box.fill("She is a teacher.");
  await panel.getByRole("button", { name: "Check", exact: true }).click();
  await expect(result.getByRole("heading", { name: "✅ No mistakes found" })).toBeVisible({ timeout: 30_000 });
  await expect(result.getByTestId("teacher-comment")).toContainText("Excellent work!");

  // The mode is remembered by the address, and switching keeps each mode's work.
  await page.reload();
  await expect(page.getByRole("tab", { name: /Free writing/ })).toHaveAttribute("aria-selected", "true");
  await page.getByLabel("Your writing").fill("Kept here.");
  await page.getByRole("tab", { name: /Answer a question/ }).click();
  await page.getByRole("tab", { name: /Free writing/ }).click();
  await expect(page.getByLabel("Your writing")).toHaveValue("Kept here.");
});
