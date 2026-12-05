import { expect, test } from "@playwright/test";
import { DASHBOARD, EDITOR, signIn } from "./helpers";

// The New reading page's Translation section has Apply too (ADR 0035): it saves the lesson as a draft, starts the
// translations and grammar, and opens the lesson's Script step to watch them being made.
test("Apply on the New reading page saves the lesson and starts its translation", async ({ page }) => {
  test.setTimeout(150_000);
  const slug = `apply-${Date.now().toString(36)}`;
  await signIn(page, EDITOR);
  await page.goto(`${DASHBOARD}/lessons/new`);
  const choice = page.locator("#translation-choice");
  const apply = choice.getByRole("button", { name: "Apply", exact: true });
  await expect(apply).toBeDisabled(); // no title yet
  await page.getByLabel("Title").fill(`Apply ${slug.slice(6)}`);
  await page.getByLabel("Web address").fill(slug);
  await page.getByLabel("Lesson text").click();
  await page.keyboard.type("Owls hunt at night.");
  await choice.getByRole("checkbox", { name: /French/ }).check();
  await apply.click();

  await expect(page).toHaveURL(/\/lessons\/[0-9a-f-]+\?step=script/);
  await expect(page.locator("#preparation-status")).toHaveText(/All done/, { timeout: 90_000 });
  await expect(page.locator("#translation-grammar").getByRole("listitem")).toHaveText([
    /Vietnamese translation.*1 of 1 sentence/,
    /French translation.*1 of 1 sentence/,
    /Grammar colours.*1 of 1 sentence/,
    /Vietnamese chunk-by-chunk translation/,
    /French chunk-by-chunk translation/,
  ]);
});
