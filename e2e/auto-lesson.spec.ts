import { expect, test } from "@playwright/test";
import { DASHBOARD, EDITOR, signIn } from "./helpers";

// Auto Create Lesson (ADR 0029). The e2e worker writes with the fixed fake (TRANSLATION_PROVIDER=fake), so no
// language model is called.

test("an admin has the AI write a lesson, which lands in the editor as a draft to check", async ({ page }) => {
  test.setTimeout(120_000);
  const word = Math.random().toString(36).slice(2, 8);
  const topic = `otters ${word}`;

  await signIn(page, EDITOR);
  await page.goto(`${DASHBOARD}/lessons`);
  await page.getByRole("link", { name: "✨ Auto Create Lesson" }).click();
  await expect(page.getByRole("heading", { name: "✨ Auto Create Lesson", level: 1 })).toBeVisible();
  // The manual page stays as it was, one link away.
  await expect(page.getByRole("link", { name: "Create reading" })).toBeVisible();

  await page.getByLabel("Topic (optional)").fill(topic);
  await page.getByRole("radiogroup", { name: "Level" }).getByRole("radio", { name: /^B1/ }).click();
  await page
    .getByRole("radiogroup", { name: "Length" })
    .getByRole("radio", { name: /About 400 words/ })
    .click();
  await expect(page.getByLabel(/Academic exam-style/)).toBeChecked();
  await page.getByRole("button", { name: "✨ Create lesson" }).click();

  // The draft opens at once; the script arrives when the AI has written it.
  await expect(page).toHaveURL(/\/lessons\/[0-9a-f-]{36}$/);
  const title = `A Short Reading About Otters ${word.charAt(0).toUpperCase()}${word.slice(1)}`;
  await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("✨ Written by the local AI.")).toBeVisible();
  await expect(page.getByText(`/reading/a-short-reading-about-otters-${word}`)).toBeVisible();
  await expect(page.getByLabel("Lesson text")).toContainText(`This is paragraph 1 about ${topic}.`);
  await expect(page.getByLabel("Lesson text")).toContainText(`This is paragraph 4 about ${topic}.`);
});
