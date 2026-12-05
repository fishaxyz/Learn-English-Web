import { expect, test } from "@playwright/test";
import { DASHBOARD, EDITOR, signIn, saveAndEdit } from "./helpers";

// Deleting a reading for good (ADR 0040): owners and admins, from the Reading Library's "…" menu or the editor.
test("an owner deletes a draft reading; a published one must be archived first", async ({ page }) => {
  const stamp = Date.now().toString(36);
  await signIn(page, EDITOR); // invited as OWNER

  async function draft(slug: string, title: string) {
    await page.goto(`${DASHBOARD}/lessons`);
    await page.getByRole("link", { name: "Create reading" }).click();
    await page.getByLabel("Title").fill(title);
    await page.getByLabel("Web address").fill(slug);
    await saveAndEdit(page, title);
  }

  // From the library's menu.
  const slug = `delete-me-${stamp}`;
  await draft(slug, `Delete Me ${stamp}`);
  await page.goto(`${DASHBOARD}/lessons?q=${slug}`);
  const table = page.getByRole("table");
  await expect(table.getByRole("link", { name: `Delete Me ${stamp}` })).toBeVisible();
  await page
    .getByRole("button", { name: new RegExp(`^Actions for “Delete Me ${stamp}”$`, "i") })
    .last()
    .click();
  let asked = "";
  page.once("dialog", (d) => {
    asked = d.message();
    void d.accept();
  });
  await page.getByRole("button", { name: "Delete…" }).click();
  await expect(page.getByText(new RegExp(`^Deleted “Delete Me ${stamp}”\\.$`, "i"))).toBeVisible();
  expect(asked).toContain("can't be undone");
  await expect(page.getByText("No readings match these filters.")).toBeVisible();

  // From the editor, which then goes back to the library.
  const second = `delete-too-${stamp}`;
  await draft(second, `Delete Too ${stamp}`);
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Delete lesson" }).click();
  await expect(page.getByRole("heading", { name: "Reading Library" })).toBeVisible();
  await page.goto(`${DASHBOARD}/lessons?q=${second}`);
  await expect(page.getByText("No readings match these filters.")).toBeVisible();

  // A published lesson's menu says to archive it first, and has no Delete.
  await page.goto(`${DASHBOARD}/lessons?tab=published`);
  await page
    .getByRole("button", { name: /^Actions for/ })
    .last()
    .click();
  await expect(page.getByText("To delete a published lesson, archive it first.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete…" })).toHaveCount(0);
});
