import { expect, test } from "@playwright/test";
import {
  addQuestion,
  DASHBOARD,
  EDITOR,
  linkWord,
  makeTestVoiceover,
  publishNow,
  saveAndEdit,
  signIn,
  WEBSITE,
} from "./helpers";

// Paragraph letters (ADR 0036): a script file's "[A] - …" letters are kept beside the paragraphs, not in their text,
// so the voice-over doesn't read them; the editor and the reading page show each as a letter in a circle.
test("a script file's paragraph letters show in circles and stay out of the text", async ({ page }) => {
  test.setTimeout(150_000);
  const slug = `letters-${Date.now().toString(36)}`;
  const title = `Letters ${slug.slice(8)}`;
  await signIn(page, EDITOR);
  await page.goto(`${DASHBOARD}/lessons/new`);
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Web address").fill(slug);
  await saveAndEdit(page, title);

  const script = ["Passage:", "[A] - Owls hunt at night.", "[B] - Bats sleep on their commute home."].join("\n");
  await page
    .getByLabel("Choose a script file (.txt or .docx)")
    .setInputFiles({ name: "owls.txt", mimeType: "text/plain", buffer: Buffer.from(script) });
  const text = page.getByLabel("Lesson text");
  await expect(text.locator("p[data-label]")).toHaveCount(2);
  await expect(text.locator('p[data-label="A"]')).toHaveText("Owls hunt at night.");
  await expect(text).not.toContainText("[A]");
  // Typing a letter at the start of a paragraph makes it a circle too.
  await text.locator('p[data-label="B"]').click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("[C] - Moths fly to lamps.");
  await expect(text.locator('p[data-label="C"]')).toHaveText("Moths fly to lamps.");
  await linkWord(page, "commute");
  await page.getByRole("button", { name: "Save script" }).click();
  await expect(page.getByRole("button", { name: "Script saved" })).toBeVisible();

  await makeTestVoiceover(page);
  await addQuestion(page, "Owls hunt by day.", "FALSE");
  await publishNow(page);

  await page.goto(`${WEBSITE}/reading/${slug}`);
  const article = page.locator("#panel-article");
  await expect(article.locator(".paragraph-label")).toHaveText([/^A/, /^B/, /^C/]);
  await expect(article.locator('p[data-label="A"]')).toContainText("Owls hunt at night.");
  await expect(article).not.toContainText("[A]");
});
