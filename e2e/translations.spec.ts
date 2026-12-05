import { expect, test } from "@playwright/test";
import {
  addQuestion,
  DASHBOARD,
  EDITOR,
  linkWord,
  makeTestVoiceover,
  saveAndEdit,
  signIn,
  WEBSITE,
  publishNow,
  goToStep,
  waitForTranslationAndGrammar,
} from "./helpers";

// Bilingual reading (ADRs 0009, 0032): the script is translated into Vietnamese automatically when it's saved (the
// test worker's fake translator marks each sentence "[VI] …" instead of calling the local AI), approved as it comes;
// an admin can still edit one. Saving a changed script translates just the changed sentence.
test("a lesson is translated automatically, an admin edits one, and learners read it bilingually", async ({ page }) => {
  test.setTimeout(150_000);
  const slug = `bilingual-${Date.now().toString(36)}`;
  const title = `Bilingual ${slug.slice(10)}`;
  await signIn(page, EDITOR);
  await page.goto(`${DASHBOARD}/lessons/new`);
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Web address").fill(slug);
  await saveAndEdit(page, title);

  await page.getByLabel("Lesson text").click();
  await page.keyboard.type("Her commute is long. She reads on the train.");
  await linkWord(page, "commute");
  await page.getByRole("button", { name: "Save script" }).click();
  await expect(page.getByRole("button", { name: "Script saved" })).toBeVisible();

  // Translation & grammar in the Publish step: made automatically, nothing to press.
  await goToStep(page, "Publish");
  const auto = page.locator("#translation-grammar");
  await waitForTranslationAndGrammar(page);
  await expect(page.locator("#preparation-status")).toHaveText(/All done/);
  await expect(auto.getByText("2 of 2 sentences").first()).toBeVisible();
  await auto.getByText("Review and edit").click();
  const section = page.locator("#translation");
  const first = section.getByRole("textbox", { name: "Vietnamese translation of “Her commute is long.”" });
  await expect(first).toHaveValue("[VI] Her commute is long.");
  // Both sentences' translations, and their chunk-by-chunk translations, are marked.
  await expect(section.getByText("Auto-approved")).toHaveCount(4);

  // The admin rewrites one and approves it.
  await first.fill("Quãng đường đi làm của cô ấy dài.");
  await expect(section.getByText("Edited")).toBeVisible();
  await section.getByRole("button", { name: "Approve the Vietnamese translation of “Her commute is long.”" }).click();
  await expect(section.getByText("Approved 1 translation.")).toBeVisible();
  await expect(section.getByText("Auto-approved")).toHaveCount(3); // the edited one is the admin's now

  // A new sentence is translated when the Publish step opens again; the edited one keeps the admin's text.
  await goToStep(page, "Script");
  await page.getByLabel("Lesson text").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" It takes an hour.");
  await page.getByRole("button", { name: "Save script" }).click();
  await expect(page.getByRole("button", { name: "Script saved" })).toBeVisible();
  await goToStep(page, "Publish");
  await waitForTranslationAndGrammar(page);
  await expect(auto.getByText("3 of 3 sentences").first()).toBeVisible();
  await expect(section.getByRole("textbox", { name: "Vietnamese translation of “It takes an hour.”" })).toHaveValue(
    "[VI] It takes an hour."
  );
  await expect(first).toHaveValue("Quãng đường đi làm của cô ấy dài.");

  // Publish: all three reach learners, the edited one in the admin's words.
  await makeTestVoiceover(page);
  await addQuestion(page, "She reads on the bus.", "FALSE");
  await publishNow(page);

  await page.goto(`${WEBSITE}/reading/${slug}`);
  await page.getByRole("switch", { name: "Translation" }).click();
  await expect(page.getByText("Quãng đường đi làm của cô ấy dài.")).toBeVisible();
  await expect(page.getByText("[VI] She reads on the train.")).toBeVisible();
  await expect(page.getByText("[VI] It takes an hour.")).toBeVisible();
  // No French yet: the page says so.
  await page.getByRole("combobox", { name: "Translation language" }).first().selectOption("fr");
  await expect(page.getByText("There’s no French translation for this lesson yet.")).toBeVisible();
});
