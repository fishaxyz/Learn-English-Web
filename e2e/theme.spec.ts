import { expect, test } from "@playwright/test";
import { WEBSITE } from "./helpers";

// Learners choose the site's look in the header: Lavender (the default) or Planner. The browser remembers it.
test("a learner switches the site's theme, and it's remembered", async ({ page }) => {
  await page.goto(`${WEBSITE}/`);
  const html = page.locator("html");
  await expect(html).not.toHaveAttribute("data-theme", /.+/);
  const picker = page.locator("summary[aria-label='Theme']");
  await picker.click();
  await expect(page.getByRole("button", { name: /Lavender/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /Planner/ }).click();
  await expect(html).toHaveAttribute("data-theme", "planner");
  // A handwritten font and dotted paper.
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/Patrick/i);

  // Kept on the next page, before anything renders.
  await page.goto(`${WEBSITE}/reading`);
  await expect(html).toHaveAttribute("data-theme", "planner");
  await picker.click();
  await expect(page.getByRole("button", { name: /Planner/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /Lavender/ }).click();
  await expect(html).not.toHaveAttribute("data-theme", /.+/);
  await page.reload();
  await expect(html).not.toHaveAttribute("data-theme", /.+/);
});
