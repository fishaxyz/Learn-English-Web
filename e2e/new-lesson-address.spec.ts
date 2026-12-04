import { expect, test } from "@playwright/test";
import { DASHBOARD, EDITOR, signIn } from "./helpers";

// A title whose web address is already taken (the seed's "A Morning Commute"): the address made from the title
// becomes a free one by itself; one typed by hand is flagged, with a free one to use in a click. Then "Save and
// continue" saves the lesson and opens its Vocabulary step.
test("a taken web address is caught before saving, and Save and continue opens the lesson", async ({ page }) => {
  await signIn(page, EDITOR);
  await page.goto(`${DASHBOARD}/lessons/new`);
  await page.getByLabel("Title").fill("A Morning Commute");
  const address = page.getByLabel("Web address");
  await expect(address).toHaveValue(/^a-morning-commute-\d+$/);

  // Typed by hand: flagged, and the buttons wait.
  await address.fill("a-morning-commute");
  const flag = page.getByRole("alert").filter({ hasText: "already used by another lesson" });
  await expect(flag).toBeVisible();
  const save = page.getByRole("button", { name: "Save and continue: Vocabulary →" });
  await expect(save).toBeDisabled();
  await flag.getByRole("button", { name: /^Use a-morning-commute-\d+$/ }).click();
  await expect(address).toHaveValue(/^a-morning-commute-\d+$/);
  await expect(flag).toBeHidden();

  await page.getByLabel("Lesson text").click();
  await page.keyboard.type("Her commute is long, so she reads on the train.");
  await save.click();
  await expect(page.getByRole("heading", { level: 1, name: "A Morning Commute" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Step 2 · Vocabulary" })).toBeVisible();
  // Step 2 starts with the choice: the vocabulary file or the AI.
  await expect(page.getByRole("radio", { name: "Upload Vocabulary File" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "Suggest with AI" })).toBeVisible();
});
