import { expect, test } from "@playwright/test";
import { addQuestion, DASHBOARD, EDITOR, linkWord, makeTestVoiceover, saveAndEdit, signIn, WEBSITE } from "./helpers";

// Learners find a lesson on the Reading page: by part of its title, or by a word in its text, with the level kept.
test("a learner searches the Reading page for a lesson", async ({ page }) => {
  test.setTimeout(150_000);
  const slug = `search-${Date.now().toString(36)}`;
  const title = `Searchable ${slug.slice(7)}`;
  await signIn(page, EDITOR);
  await page.goto(`${DASHBOARD}/lessons/new`);
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Web address").fill(slug);
  await saveAndEdit(page, title);
  await page.getByLabel("Lesson text").click();
  await page.keyboard.type("Her commute is long. She watches the hummingbirds on the way.");
  await linkWord(page, "commute");
  await page.getByRole("button", { name: "Save script" }).click();
  await expect(page.getByRole("button", { name: "Script saved" })).toBeVisible();
  await makeTestVoiceover(page);
  await addQuestion(page, "She drives to work.", "NOT_GIVEN");
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Publish now" }).click();
  await expect(page.getByText(/Published as revision 1\./)).toBeVisible();

  await page.goto(`${WEBSITE}/reading`);
  const search = page.getByRole("searchbox", { name: "Find a lesson" });
  // Part of the title.
  await search.fill(`able ${slug.slice(7)}`);
  await search.press("Enter");
  await expect(page).toHaveURL(/\/reading\?q=/);
  await expect(page.getByRole("status")).toContainText(`Lessons matching “able ${slug.slice(7)}”`);
  await expect(page.getByRole("link", { name: new RegExp(title, "i") })).toBeVisible();
  // A word in the text.
  await search.fill("hummingbirds");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByRole("link", { name: new RegExp(title, "i") })).toBeVisible();
  // The level is kept with the search (this lesson has none, so C2 finds nothing).
  await page.getByRole("navigation", { name: "Filter by level" }).getByRole("link", { name: "C2" }).click();
  await expect(page).toHaveURL(/level=C2/);
  await expect(page).toHaveURL(/q=hummingbirds/);
  await expect(page.getByText(/No lessons match “hummingbirds” at C2/)).toBeVisible();
  await page.getByRole("link", { name: "Clear search" }).click();
  await expect(page).toHaveURL(/\/reading\?level=C2$/);
  await expect(search).toHaveValue("");
});
