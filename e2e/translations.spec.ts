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
  applyTranslation,
  openReadingSettings,
  closeReadingSettings,
} from "./helpers";

// Bilingual reading (ADRs 0009, 0032, 0034, 0035): in the Script step the editor chooses the translation languages
// and presses Apply, which translates it into each automatically (the test worker's fake translator marks each sentence "[VI] …" or
// "[FR] …" instead of calling the local AI), approved as it comes; an admin can still edit one. Saving a changed
// script and applying again translates just the changed sentence.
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
  // The Translation choice, under the script file box: Vietnamese is ticked; French too.
  const choice = page.locator("#translation-choice");
  await expect(choice.getByRole("checkbox", { name: /Vietnamese/ })).toBeChecked();
  await choice.getByRole("checkbox", { name: /French/ }).check();
  // Nothing is made until Apply.
  await page.getByRole("button", { name: "Save script" }).click();
  await expect(page.getByRole("button", { name: "Script saved" })).toBeVisible();
  await expect(page.locator("#preparation-status")).toHaveText(/Not made yet/);

  // Apply: made automatically, one step at a time, right there.
  const auto = page.locator("#translation-grammar");
  await applyTranslation(page);
  await expect(page.locator("#preparation-status")).toHaveText(/All done/);
  await expect(auto.getByRole("listitem")).toHaveText([
    /Vietnamese translation.*2 of 2 sentences/,
    /French translation.*2 of 2 sentences/,
    /Grammar colours.*2 of 2 sentences/,
    /Vietnamese chunk-by-chunk translation.*2 of 2 sentences/,
    /French chunk-by-chunk translation.*2 of 2 sentences/,
  ]);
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

  // A new sentence is translated on Apply (which saves the script first); the edited one keeps the admin's text.
  await page.getByLabel("Lesson text").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" It takes an hour.");
  await applyTranslation(page);
  await expect(page.getByRole("button", { name: "Script saved" })).toBeVisible();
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
  // And in French, the other chosen language.
  await (await openReadingSettings(page)).getByRole("combobox", { name: "Translation language" }).selectOption("fr");
  await closeReadingSettings(page);
  await expect(page.getByText("[FR] She reads on the train.")).toBeVisible();
});
