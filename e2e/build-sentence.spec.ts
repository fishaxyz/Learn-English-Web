import { expect, test } from "@playwright/test";
import { WEBSITE } from "./helpers";

// Build a sentence (ADR 0047). The e2e stack runs the writing service with fixed fake answers (WRITING_PROVIDER=fake):
// a fixed set of 5 prompts, and the fake corrector fixes "buyed" → "bought".

test("a learner builds full sentences from key words, sees mistakes and missing words, and gets a score", async ({
  page,
}) => {
  await page.goto(`${WEBSITE}/writing`);
  await page.getByRole("tab", { name: /Build a sentence/ }).click();
  await expect(page).toHaveURL(/mode=build/);
  const panel = page.getByRole("tabpanel", { name: /Build a sentence/ });
  await panel.getByRole("radiogroup", { name: "Level" }).getByRole("radio", { name: "A2" }).click();
  await panel.getByRole("radio", { name: "Work" }).click();
  await panel.getByRole("button", { name: "Get 5 prompts" }).click();

  const prompts = panel.getByRole("list", { name: "Prompts" }).getByRole("listitem");
  await expect(prompts).toHaveCount(5);
  await expect(prompts.first().getByTestId("sentence-prompt")).toHaveText("Who / greet / new hires / Monday morning?");

  // Right first time.
  const first = prompts.nth(0);
  await first.getByRole("textbox").fill("Who greets the new hires on Monday morning?");
  await first.getByRole("button", { name: "Check" }).click();
  await expect(first.getByText("✅ Correct!")).toBeVisible();
  await expect(first.getByTestId("model-answer")).toHaveCount(0); // the same as theirs: not repeated

  // Stuck: show the answer without checking.
  const second = prompts.nth(1);
  await second.getByRole("button", { name: "Show answer" }).click();
  await expect(second.getByTestId("model-answer")).toHaveText(
    "What equipment does new staff receive on their first day?"
  );

  // Words left out are listed.
  const third = prompts.nth(2);
  await third.getByRole("textbox").fill("I go to work every day.");
  await third.getByRole("button", { name: "Check" }).click();
  await expect(third.getByText("❌ Not quite. Try again.")).toBeVisible();
  await expect(third.getByText("Missing words:")).toBeVisible();
  await expect(third.locator("em")).toHaveText(["bus"]);

  // A mistake is crossed out in red with its fix in green; fixing it and checking again counts.
  const fourth = prompts.nth(3);
  await fourth.getByRole("textbox").fill("She buyed a new laptop last week.");
  await fourth.getByRole("button", { name: "Check" }).click();
  const mistakes = fourth.getByLabel("Your mistakes");
  await expect(mistakes.locator("del")).toHaveText(["wrong: buyed"]);
  await expect(mistakes.locator("ins")).toHaveText(["fix: bought"]);
  await fourth.getByRole("textbox").fill("She bought a new laptop last week.");
  await fourth.getByRole("button", { name: "Check" }).click();
  await expect(fourth.getByText("✅ Correct!")).toBeVisible();

  // Every prompt tried: the score.
  await second.getByRole("textbox").fill("What equipment does new staff receive on their first day?");
  await second.getByRole("button", { name: "Check" }).click();
  await expect(second.getByText("✅ Correct!")).toBeVisible();
  const fifth = prompts.nth(4);
  await fifth.getByRole("textbox").fill("They have a meeting at ten o'clock.");
  await fifth.getByRole("button", { name: "Check" }).click();
  await expect(panel.getByRole("status")).toContainText("Score: 4 / 5 correct");
});
