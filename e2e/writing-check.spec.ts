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
  // The level's bank questions are listed until one is chosen; A2 has none here, so the AI (the fake) writes one.
  await expect(page.getByText("There are no A2 questions in the bank yet.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "📚 Browse the question list" })).toHaveAttribute(
    "aria-pressed",
    "true"
  ); // list open
  await page.getByRole("button", { name: "🎲 Get a random question" }).click();
  const question = page.getByTestId("writing-question");
  // Only the question now: the list is folded away until browsed again.
  await expect(question).toBeVisible();
  await expect(page.getByText("There are no A2 questions in the bank yet.", { exact: false })).toBeHidden();
  await expect(page.getByRole("button", { name: "📚 Browse the question list" })).toHaveAttribute(
    "aria-pressed",
    "false"
  ); // list folded
  // The fake takes turns between two questions a level; ask again until it's the breakfast one.
  await expect(question).toHaveText(/What do you usually eat for breakfast\?|What did you do last weekend\?/);
  if ((await question.textContent()) !== "What do you usually eat for breakfast?") {
    await page.getByRole("button", { name: "🎲 Get a random question" }).click();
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
  await expect(result.getByRole("button", { name: "Grammar: Verb tense (“go”)" })).toBeVisible();
  await expect(result.getByRole("list", { name: "Mistakes" })).toHaveCount(0); // explained in pop-ups, no cards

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
  await page.getByRole("button", { name: "🎲 Get a random question" }).click();
  await expect(question).toHaveText("What did you do last weekend?");
  await expect(page.getByLabel("Your answer")).toHaveValue("");
  await expect(result).toHaveCount(0);
  await expect(hints.getByText("Ideas to think about")).toBeHidden();

  // Answers stop at 300 words.
  await page.getByLabel("Your answer").fill(Array(301).fill("word").join(" "));
  await expect(page.getByText("301 / 300 words: make it shorter.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Check", exact: true })).toBeDisabled();
});

test("a learner checks free writing, and the mode is kept in the address", async ({ page }) => {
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
  // (Visible text only: each fix carries its hidden pop-up.)
  await expect(result.getByText("Corrected:").locator("..").locator("p")).toHaveText(
    "Yesterday I went to the shop and bought an apple.",
    { useInnerText: true }
  );

  // Each mistake is marked on the learner's own words; there are no cards under the box.
  await expect(result.getByRole("button", { name: /^Grammar: / })).toHaveCount(3);
  await expect(result.getByRole("list", { name: "Mistakes" })).toHaveCount(0);
  // A notice next to the title says how to see the explanations.
  await expect(result.getByText("💡 Hover over (or tap) a highlighted mistake to see why")).toBeVisible();

  // Hovering over a mistake pops up its explanation; a tap (focus) does too.
  const tip = result.getByRole("tooltip").filter({ hasText: "Use the past tense for finished actions." });
  await expect(tip.first()).toBeHidden();
  await result.getByRole("button", { name: "Grammar: Verb tense (“go”)" }).hover();
  await expect(tip.first()).toBeVisible();
  await page.mouse.move(0, 0);
  await result.getByRole("button", { name: "Grammar: Article or determiner (“a”)" }).focus();
  await expect(result.getByRole("tooltip").filter({ hasText: "Use 'an' before a vowel sound." }).first()).toBeVisible();

  // The corrected text highlights each fix, and hovering one explains it too.
  const fixes = result.locator("[data-fix]");
  await expect(fixes).toHaveText(["went", "bought", "an"]);
  await fixes.nth(1).hover();
  await expect(
    result.getByRole("tooltip").filter({ hasText: "'Buy' is irregular: its past tense is 'bought'." }).last()
  ).toBeVisible();

  // One paragraph: one button for its better versions.
  await result.getByRole("button", { name: "✨ Show natural & academic versions", exact: true }).click();
  await expect(result.getByRole("article", { name: "Natural version" })).toContainText(
    "Yesterday I went to the shop and bought an apple, you know."
  );

  // A word no English word list knows is flagged, with a spelling hint rather than a guess.
  await box.fill("The shopkeper was very nice.");
  await box.press("ControlOrMeta+Enter");
  await expect(result.getByRole("heading", { name: "1 thing to fix", exact: true })).toBeVisible({ timeout: 30_000 });
  await result.getByRole("button", { name: "Spelling: Check the spelling (“shopkeper”)" }).hover();
  await expect(result.getByRole("tooltip").filter({ hasText: "Check how it's spelt." })).toBeVisible();

  // A correct text says so.
  await box.fill("She is a teacher.");
  await panel.getByRole("button", { name: "Check", exact: true }).click();
  await expect(result.getByRole("heading", { name: "✅ No mistakes found" })).toBeVisible({ timeout: 30_000 });
  await expect(result.getByTestId("hover-notice")).toHaveCount(0); // nothing to hover over

  // The mode is remembered by the address, and switching keeps each mode's work.
  await page.reload();
  await expect(page.getByRole("tab", { name: /Free writing/ })).toHaveAttribute("aria-selected", "true");
  await page.getByLabel("Your writing").fill("Kept here.");
  await page.getByRole("tab", { name: /Answer a question/ }).click();
  await page.getByRole("tab", { name: /Free writing/ }).click();
  await expect(page.getByLabel("Your writing")).toHaveValue("Kept here.");
});

test("switching level closes the hints and shows that level's own question and answer", async ({ page }) => {
  await page.goto(`${WEBSITE}/writing`);
  const levels = page.getByRole("radiogroup", { name: "Level" });
  const question = page.getByTestId("writing-question");
  const hints = page.getByRole("group").filter({ hasText: "Need ideas? Show hints" });
  // The level shown (other levels' answers are kept, hidden).
  const answer = page.getByLabel("Your answer").filter({ visible: true });

  // A2: a question, its hints open, an answer started.
  await levels.getByRole("radio", { name: "A2" }).click();
  await page.getByRole("button", { name: "🎲 Get a random question" }).click();
  await expect(question).toHaveText(/What do you usually eat for breakfast\?|What did you do last weekend\?/);
  const a2 = await question.textContent();
  await hints.getByText("Need ideas? Show hints").click();
  await expect(hints.getByText("Who is with you?")).toBeVisible({ timeout: 30_000 });
  await answer.fill("I eat toast.");

  // B1 has nothing yet: no question, no hints, no answer box until asked.
  await levels.getByRole("radio", { name: "B1" }).click();
  await expect(question).toHaveCount(0);
  await expect(page.getByText(/Pick a question from the list, or press/)).toBeVisible();
  await expect(page.getByText("Who is with you?")).toBeHidden();
  await expect(answer).toHaveCount(0);
  await page.getByRole("button", { name: "🎲 Get a random question" }).click();
  await expect(question).toBeVisible();
  await expect(question).not.toHaveText(a2 ?? "");
  await expect(answer).toHaveValue("");
  await expect(hints.getByText("Ideas to think about")).toBeHidden(); // its own hints, closed

  // Back to A2: its question and answer as they were, hints closed but kept (they open at once).
  await levels.getByRole("radio", { name: "A2" }).click();
  await expect(question).toHaveText(a2 ?? "");
  await expect(answer).toHaveValue("I eat toast.");
  await expect(hints.getByText("Who is with you?")).toBeHidden();
  await hints.getByText("Need ideas? Show hints").click();
  await expect(hints.getByText("Who is with you?")).toBeVisible();
  await expect(hints.getByText(/Thinking of ideas/)).toHaveCount(0);
});
