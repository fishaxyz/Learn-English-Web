import { expect, test } from "@playwright/test";
import { DASHBOARD, EDITOR, linkWord, makeTestVoiceover, publishNow, signIn } from "./helpers";

// Making a reading step by step (ADR 0030): the New reading page is step 1, the script; saving it opens the lesson
// at step 2, the vocabulary; then the question bank, the voice-over and publishing.
test("an editor makes a reading step by step and publishes it", async ({ page }) => {
  test.setTimeout(120_000);
  const slug = `complete-${Date.now().toString(36)}`;
  const title = `Complete ${slug.slice(9)}`;
  await signIn(page, EDITOR);
  await page.goto(`${DASHBOARD}/lessons/new`);
  const steps = page.getByRole("navigation", { name: "Lesson steps" });
  await expect(steps.getByRole("button")).toHaveText([/Script/, /Vocabulary/, /Question bank/, /Publish/]);
  // Until the script is saved, only step 1 is open.
  await expect(steps.getByRole("button", { name: /^Vocabulary/ })).toBeDisabled();

  // 1. Script, with a linked word.
  await page.getByLabel("Title").fill(title);
  await expect(page.getByLabel("Web address")).toHaveValue(slugOf(title));
  await page.getByLabel("Web address").fill(slug);
  await page.getByLabel("Level").selectOption("A2");
  await page.getByLabel("Lesson text").click();
  await page.keyboard.type("Her commute is long.");
  await linkWord(page, "commute");
  await page.getByRole("button", { name: "Save and continue: Vocabulary →" }).click();

  // 2. Vocabulary: the lesson opens here, and remembers its step in the address.
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Step 2 · Vocabulary" })).toBeVisible();
  await expect(page).toHaveURL(/\?step=vocabulary$/);
  await expect(steps.getByRole("button", { name: /^Script Done/ })).toBeVisible();
  await expect(page.getByText(/^1 item linked/)).toBeVisible();
  await page.getByRole("button", { name: "Next: Question bank →" }).click();

  // 3. Question bank: Save and continue saves the exercises and moves on.
  await expect(page.getByRole("heading", { level: 2, name: "Step 3 · Question bank" })).toBeVisible();
  await page.getByRole("button", { name: "Add an exercise set" }).click();
  await page.getByRole("button", { name: "True / False / Not given" }).click();
  await page.getByLabel("Statement").fill("Her commute is short.");
  await page.getByLabel("Answer").selectOption("FALSE");
  await page.getByRole("button", { name: "Save and continue →" }).click();

  // 4. Publish: the voice-over is made here, last (the free test voice), then the lesson goes out.
  await expect(page.getByRole("heading", { level: 2, name: "Step 4 · Publish" })).toBeVisible();
  await expect(steps.getByRole("button", { name: /^Question bank Done/ })).toBeVisible();
  await expect(page.getByText("Still to finish: Voice-over")).toBeVisible();
  await page.reload(); // the step is kept in the address
  await expect(page.getByRole("heading", { level: 2, name: "Step 4 · Publish" })).toBeVisible();
  // Inside Publish: Translation & grammar (automatic), then the voice-over, then the publish buttons.
  const publish = page.locator("#publish");
  const headings = publish.getByRole("heading", { level: 3 });
  await expect(headings.first()).toHaveText("Translation & grammar");
  await expect(headings.nth(1)).toHaveText("Voice-over");
  await expect(headings.last()).toHaveText("Publish the lesson");
  await makeTestVoiceover(page);
  await expect(page.getByText("Every step is done: preview it, then publish")).toBeVisible();
  await publishNow(page);
});

const slugOf = (t: string) =>
  t
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
