import { expect, test } from "@playwright/test";
import { WEBSITE } from "./helpers";

// Build a sentence (ADR 0047, 0048), one prompt at a time. A2 Work has no bank prompts in the e2e database, so the
// writing service's fake writes them live, always the same five in order; its corrector fixes "buyed" → "bought".

test("a learner builds full sentences one at a time, with mistakes, missing words and a running score", async ({
  page,
}) => {
  await page.goto(`${WEBSITE}/writing`);
  await page.getByRole("tab", { name: /Build a sentence/ }).click();
  await expect(page).toHaveURL(/mode=build/);
  const panel = page.getByRole("tabpanel", { name: /Build a sentence/ });
  await panel.getByRole("radiogroup", { name: "Level" }).getByRole("radio", { name: "A2" }).click();
  // All topics, mixed, is the default.
  await expect(panel.getByRole("radio", { name: "All" })).toHaveAttribute("aria-checked", "true");
  await panel.getByRole("radio", { name: "Work" }).click();
  await panel.getByRole("button", { name: "Start" }).click();

  // One prompt at a time, written live (the bank has none here).
  const card = (n: number) => panel.getByRole("region", { name: `Prompt ${n}` });
  await expect(card(1).getByTestId("sentence-prompt")).toHaveText("Who / greet / new hires / Monday morning?");
  await expect(card(1).getByText("Written just now by our AI", { exact: false })).toBeVisible();
  await expect(card(1).getByRole("textbox")).toBeFocused();
  await card(1).getByRole("textbox").fill("Who greets the new hires on Monday morning?");
  await card(1).getByRole("button", { name: "Check" }).click();
  await expect(card(1).getByText("✅ Correct!")).toBeVisible();
  await expect(card(1).getByTestId("model-answer")).toHaveCount(0); // the same as theirs: not repeated
  await expect(panel.getByRole("status")).toHaveText("Score: 1 / 1 correct");

  // Stuck: show the answer, then move on (not counted as tried).
  await card(1).getByRole("button", { name: "Next →" }).click();
  await expect(card(2).getByTestId("sentence-prompt")).toHaveText(
    "What / equipment / new staff / receive / first day?"
  );
  await expect(card(1)).toHaveCount(0);
  await card(2).getByRole("button", { name: "Show answer" }).click();
  await expect(card(2).getByTestId("model-answer")).toHaveText(
    "What equipment does new staff receive on their first day?"
  );
  await card(2).getByRole("button", { name: "Next →" }).click();

  // Words left out are listed; fixing the sentence and checking again counts it right.
  await card(3).getByRole("textbox").fill("I go to work every day.");
  await card(3).getByRole("button", { name: "Check" }).click();
  await expect(card(3).getByText("❌ Not quite. Try again.")).toBeVisible();
  await expect(card(3).locator("em")).toHaveText(["bus"]);
  await expect(panel.getByRole("status")).toHaveText("Score: 1 / 2 correct");
  await card(3).getByRole("textbox").fill("I go to work by bus every day.");
  await card(3).getByRole("button", { name: "Check" }).click();
  await expect(card(3).getByText("✅ Correct!")).toBeVisible();
  await expect(panel.getByRole("status")).toHaveText("Score: 2 / 2 correct");

  // A mistake is crossed out in red with its fix in green.
  await card(3).getByRole("button", { name: "Next →" }).click();
  await card(4).getByRole("textbox").fill("She buyed a new laptop last week.");
  await card(4).getByRole("button", { name: "Check" }).click();
  const mistakes = card(4).getByLabel("Your mistakes");
  await expect(mistakes.locator("del")).toHaveText(["wrong: buyed"]);
  await expect(mistakes.locator("ins")).toHaveText(["fix: bought"]);
  await expect(panel.getByRole("status")).toHaveText("Score: 2 / 3 correct");

  // It goes on: the fifth, then more.
  await card(4).getByRole("button", { name: "Next →" }).click();
  await expect(card(5).getByTestId("sentence-prompt")).toHaveText("They / have / meeting / ten o'clock");
  await card(5).getByRole("button", { name: "Skip →" }).click();
  await expect(card(6)).toBeVisible();
});
