import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { DASHBOARD, EDITOR, makeTestVoiceover, saveAndEdit, signIn, WEBSITE, publishNow, goToStep } from "./helpers";

const API = process.env.API_URL ?? "http://localhost:4400";
const fixture = (name: string) => ({
  name,
  mimeType: "text/plain",
  buffer: readFileSync(join(__dirname, "../apps/dashboard/test/fixtures", name)),
});

/** The lesson's words with cards, straight from the API (the worker adds them after publishing). */
async function wordCount(slug: string) {
  const res = await fetch(`${API}/graphql`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      query: `query($slug: String!) { resourceBySlug(kind: READING, slug: $slug) { ... on ReadingResource { words { entryId } } } }`,
      variables: { slug },
    }),
  });
  const body = (await res.json()) as { data?: { resourceBySlug?: { words: unknown[] } | null } };
  return body.data?.resourceBySlug?.words.length ?? 0;
}

// The Quick dictionary (ADR 0014): publishing a lesson adds its words (the test stack's worker drafts stand-in
// Vietnamese and silent voices); editors check words in the admin page. The card on the article is off for now.
test("a published lesson's words get Quick dictionary cards, and editors can correct them", async ({ page }) => {
  test.setTimeout(240_000);
  const slug = `quick-${Date.now().toString(36)}`;
  const title = `Quick ${slug.slice(6)}`;
  await signIn(page, EDITOR);
  await page.goto(`${DASHBOARD}/lessons/new`);
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Web address").fill(slug);
  await saveAndEdit(page, title);
  // The text is still empty, so the file fills it without asking.
  await page.getByLabel("Choose a script file (.txt or .docx)").setInputFiles(fixture("vanishing-dark-reading.txt"));
  await page.getByRole("button", { name: "Save script" }).click();
  await expect(page.getByRole("button", { name: "Script saved" })).toBeVisible();
  await goToStep(page, "Question bank");
  await page
    .getByLabel("Choose a questions file (.txt or .docx)")
    .setInputFiles(fixture("vanishing-dark-questions.txt"));
  await page.getByRole("button", { name: "Save exercises" }).click();
  await expect(page.getByRole("button", { name: "Exercises saved" })).toBeVisible();
  await goToStep(page, "Vocabulary");
  await page.locator("#vocabulary").getByRole("radio", { name: "Upload Vocabulary File" }).click();
  const section = page.locator("#vocabulary");
  await section.getByLabel("Choose a file (.txt or .docx)").setInputFiles(fixture("vanishing-dark-vocabulary.txt"));
  await section.getByRole("button", { name: "Add the sheet" }).click();
  await section.getByRole("button", { name: "✓ Approve all drafts (30)" }).click();
  await expect(section.getByText("30 approved · 0 to check")).toBeVisible();
  await makeTestVoiceover(page);
  await publishNow(page);

  // The worker finds the lesson's words; the page is refreshed once they're saved.
  await expect.poll(() => wordCount(slug), { timeout: 60_000 }).toBeGreaterThan(200);

  // The card is off on the article for now (the owner's choice): a tap on a word opens nothing, and the Dictionary
  // page and the editors' tools below still use the words.
  await page.goto(`${WEBSITE}/reading/${slug}`);
  await expect(page.getByText("Tap a word for its meaning.")).toHaveCount(0);
  await page.locator("#panel-article strong", { hasText: "disrupted" }).click();
  await expect(page.getByRole("dialog", { name: /Quick dictionary/ })).toHaveCount(0);
  await expect(page.getByRole("switch", { name: /Quick dictionary/ })).toHaveCount(0);

  // Editors find the word and give it their own Vietnamese.
  await page.goto(`${DASHBOARD}/dictionary`);
  await expect(page.getByRole("heading", { name: "Quick dictionary", level: 1 })).toBeVisible();
  // Results follow the typing: there's no Find button.
  await page.getByLabel("Find a word").fill("disrupt");
  await expect(page.getByRole("button", { name: "Find" })).toHaveCount(0);
  const row = page.getByRole("listitem").filter({ has: page.getByText("disrupt", { exact: true }) });
  await row.getByRole("button", { name: "Edit" }).click();
  await row.getByLabel("Vietnamese").fill("làm gián đoạn, phá vỡ");
  await row.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved “disrupt”: every lesson shows the change.")).toBeVisible();
  await expect(row.getByText("làm gián đoạn, phá vỡ")).toBeVisible();
});
