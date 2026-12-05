import { expect, test } from "@playwright/test";
import { DASHBOARD, EDITOR, signIn, saveAndEdit } from "./helpers";

// Deleting a reading for good (ADR 0040): owners and admins, from the Reading Library's "…" menu or the editor,
// confirmed in a modal; a published lesson also asks for "DELETE" to be typed.
test("an owner deletes readings for good, confirming in a modal", async ({ page }) => {
  const stamp = Date.now().toString(36);
  await signIn(page, EDITOR); // invited as OWNER

  async function draft(slug: string, title: string) {
    await page.goto(`${DASHBOARD}/lessons`);
    await page.getByRole("link", { name: "Create reading" }).click();
    await page.getByLabel("Title").fill(title);
    await page.getByLabel("Web address").fill(slug);
    await saveAndEdit(page, title);
  }
  const menuOf = (title: string) =>
    page.getByRole("button", { name: new RegExp(`^Actions for “${title}”$`, "i") }).last();

  // A draft, from the library's menu: the modal, Cancel keeps it, then Delete for good.
  const slug = `delete-me-${stamp}`;
  await draft(slug, `Delete Me ${stamp}`);
  await page.goto(`${DASHBOARD}/lessons?q=${slug}`);
  await expect(page.getByRole("table").getByRole("link", { name: `Delete Me ${stamp}` })).toBeVisible();
  await menuOf(`Delete Me ${stamp}`).click();
  await page.getByRole("button", { name: "Delete…" }).click();
  const dialog = page.getByRole("dialog", { name: new RegExp(`Delete “Delete Me ${stamp}” for good\\?`, "i") });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("This can't be undone.")).toBeVisible();
  await expect(dialog.getByText("This lesson is live on the website.")).toHaveCount(0);
  await expect(dialog.getByLabel(/Type DELETE to confirm/)).toHaveCount(0); // a draft needs no typing
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("table").getByRole("link", { name: `Delete Me ${stamp}` })).toBeVisible();

  await menuOf(`Delete Me ${stamp}`).click();
  await page.getByRole("button", { name: "Delete…" }).click();
  await dialog.getByRole("button", { name: "Delete for good" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(new RegExp(`^Deleted “Delete Me ${stamp}”\\.$`, "i"))).toBeVisible();
  await expect(page.getByText("No readings match these filters.")).toBeVisible();

  // From the editor, which then goes back to the library.
  const second = `delete-too-${stamp}`;
  await draft(second, `Delete Too ${stamp}`);
  await page.getByRole("button", { name: "Delete lesson" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete for good" }).click();
  await expect(page.getByRole("heading", { name: "Reading Library" })).toBeVisible();
  await page.goto(`${DASHBOARD}/lessons?q=${second}`);
  await expect(page.getByText("No readings match these filters.")).toBeVisible();

  // A live lesson: the modal warns, and Delete for good waits for "DELETE" (closed here with Esc, nothing deleted;
  // the API tests delete live lessons).
  await page.goto(`${DASHBOARD}/lessons?tab=published`);
  const rows = page.getByRole("table").getByRole("row");
  const before = await rows.count();
  await page
    .getByRole("table")
    .getByRole("button", { name: /^Actions for/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Delete…" }).click();
  const live = page.getByRole("dialog");
  await expect(live.getByText("This lesson is live on the website.")).toBeVisible();
  const confirm = live.getByRole("button", { name: "Delete for good" });
  await expect(confirm).toBeDisabled();
  await live.getByLabel(/Type DELETE to confirm/).fill("delete");
  await expect(confirm).toBeDisabled(); // exactly as shown
  await live.getByLabel(/Type DELETE to confirm/).fill("DELETE");
  await expect(confirm).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(live).toBeHidden();
  await expect(rows).toHaveCount(before);
});
