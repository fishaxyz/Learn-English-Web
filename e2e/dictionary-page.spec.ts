import { expect, test } from "@playwright/test";
import { WEBSITE } from "./helpers";

// The Dictionary page (ADR 0016): any English word from the reference data; words from lessons have sounds and
// lesson links. Uses the reference data loaded by `pnpm docker:dictionary-import`.
test("a learner looks words up in the Dictionary", async ({ page }) => {
  await page.goto(WEBSITE);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Dictionary" }).click();
  await expect(page.getByRole("heading", { name: "Look up a word" })).toBeVisible();

  // A typed form: the word itself (Wiktionary has "disrupted" as an adjective), then its base word.
  await page.getByLabel("Word").fill("disrupted");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page).toHaveURL(/\/dictionary\?q=disrupted/);
  const headings = page.getByRole("article").getByRole("heading");
  await expect(headings.nth(0)).toHaveText("disrupted (adj)");
  await expect(headings.nth(1)).toHaveText("disrupt (v)");
  const disrupt = page.getByRole("article").nth(1);
  await expect(disrupt.getByText("UK", { exact: true })).toBeVisible();

  // Browsing by letter, and only the voiced words.
  await page
    .getByRole("navigation", { name: "Browse by letter" })
    .getByRole("link", { name: "g", exact: true })
    .click();
  await expect(page).toHaveURL(/q=g/);
  await expect(page.getByRole("article").first()).toBeVisible();
  await page.getByRole("switch", { name: "Only voiced words (our lessons and common words)" }).click();
  await expect(page).toHaveURL(/q=g&ours=1/);
  await expect(page.getByRole("switch", { name: "Only voiced words (our lessons and common words)" })).toHaveAttribute(
    "aria-checked",
    "true"
  );

  // Nothing found says so.
  await page.goto(`${WEBSITE}/dictionary?q=zzqqxx`);
  await expect(page.getByText("No words start with “zzqqxx”.")).toBeVisible();
});

// Wiktionary's licence (CC BY-SA 4.0): each word links its entry, the page names the licence, the footer the credits.
test("the Dictionary credits Wiktionary as its licence asks", async ({ page }) => {
  await page.goto(`${WEBSITE}/dictionary?q=disrupt`);
  const first = page.getByRole("article").first();
  await expect(first.getByRole("link", { name: "Wiktionary entry" })).toHaveAttribute(
    "href",
    "https://en.wiktionary.org/wiki/disrupt"
  );
  await expect(page.getByRole("link", { name: "CC BY-SA 4.0" })).toHaveAttribute(
    "href",
    "https://creativecommons.org/licenses/by-sa/4.0/"
  );
  await page.getByRole("contentinfo").getByRole("link", { name: "Credits & licences" }).click();
  await expect(page.getByRole("heading", { name: "Credits & licences", level: 1 })).toBeVisible();
  await expect(page.getByText("Copyright (c) 2016 dohliam")).toBeVisible();
});
