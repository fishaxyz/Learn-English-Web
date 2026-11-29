import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { DASHBOARD, EDITOR, makeTestVoiceover, saveAndEdit, signIn, WEBSITE } from "./helpers";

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

/** Clicks the middle of `word` inside the article's text `context` (a word in running text has no element). */
async function clickText(page: Page, context: string, word: string) {
  const measure = (scroll: boolean) =>
    page.evaluate(
      ({ context, word, scroll }) => {
        const root = document.querySelector("#panel-article");
        const walker = document.createTreeWalker(root ?? document.body, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const at = node.textContent?.indexOf(context) ?? -1;
          if (at < 0) continue;
          const range = document.createRange();
          const start = at + context.indexOf(word);
          range.setStart(node, start);
          range.setEnd(node, start + word.length);
          if (scroll) node.parentElement?.scrollIntoView({ block: "center" });
          const r = range.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        }
        return null;
      },
      { context, word, scroll }
    );
  // Scroll first and let it settle: a computer's card closes when the page scrolls.
  if (!(await measure(true))) throw new Error(`"${context}" isn't in the article`);
  await page.waitForTimeout(300);
  const box = await measure(false);
  if (!box) throw new Error(`"${context}" isn't in the article`);
  await page.mouse.click(box.x, box.y);
}

// The Quick dictionary (ADR 0014): publishing a lesson adds its words (the test stack's worker drafts stand-in
// Vietnamese and silent voices); learners tap a word for its card; editors check words in the admin page.
test("a published lesson's words get Quick dictionary cards, and editors can correct them", async ({ page }) => {
  test.setTimeout(240_000);
  const slug = `quick-${Date.now().toString(36)}`;
  const title = `Quick ${slug.slice(6)}`;
  await signIn(page, EDITOR);
  await page.goto(`${DASHBOARD}/lessons/new`);
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Web address").fill(slug);
  await saveAndEdit(page, title);
  page.once("dialog", (d) => void d.accept());
  await page.getByLabel("Choose a script file (.txt or .docx)").setInputFiles(fixture("vanishing-dark-reading.txt"));
  await page.getByRole("button", { name: "Save script" }).click();
  await expect(page.getByRole("button", { name: "Script saved" })).toBeVisible();
  await page
    .getByLabel("Choose a questions file (.txt or .docx)")
    .setInputFiles(fixture("vanishing-dark-questions.txt"));
  await page.getByRole("button", { name: "Save exercises" }).click();
  await expect(page.getByRole("button", { name: "Exercises saved" })).toBeVisible();
  const section = page.locator("#vocabulary");
  await section.getByLabel("Choose a file (.txt or .docx)").setInputFiles(fixture("vanishing-dark-vocabulary.txt"));
  await section.getByRole("button", { name: "Add the sheet" }).click();
  await section.getByRole("button", { name: "✓ Approve all drafts (30)" }).click();
  await expect(section.getByText("30 approved · 0 to check")).toBeVisible();
  await makeTestVoiceover(page);
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Publish now" }).click();
  await expect(page.getByText(/Published as revision 1\./)).toBeVisible();

  // The worker finds the lesson's words; the page is refreshed once they're saved.
  await expect.poll(() => wordCount(slug), { timeout: 60_000 }).toBeGreaterThan(200);

  // A learner taps "disrupted": its card.
  await page.goto(`${WEBSITE}/reading/${slug}`);
  await expect(page.getByText("Tap a word for its meaning.")).toBeVisible();
  const word = page.locator("#panel-article strong", { hasText: "disrupted" });
  await word.click();
  const card = page.getByRole("dialog", { name: "disrupted: Quick dictionary" });
  await expect(card).toBeVisible();
  await expect(card.getByText("(v)")).toBeVisible();
  await expect(card.getByText(/^past (participle|tense) of/)).toContainText("disrupt");
  await expect(card.getByText("UK", { exact: true })).toBeVisible();
  await expect(card.getByText("US", { exact: true })).toBeVisible();
  // The licence's credit: the word's entry, CC BY-SA 4.0, and the credits page.
  await expect(card.getByRole("link", { name: "“disrupt”" })).toHaveAttribute(
    "href",
    "https://en.wiktionary.org/wiki/disrupt"
  );
  await expect(card.getByRole("link", { name: "CC BY-SA 4.0" })).toBeVisible();
  // The word's sentence stays one tap away: this lesson has a voice-over (no translations, so no Translate button).
  await expect(card.getByRole("button", { name: "▶ Play sentence" })).toBeVisible();
  await expect(card.getByRole("button", { name: "🌐 Translate sentence" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();

  // A phrase is one card (ADR 0018): "carried out" opens "carry out", from either of its words.
  for (const part of ["carried", "out"]) {
    await clickText(page, "carried out over short periods", part);
    const phrase = page.getByRole("dialog", { name: "carried out: Quick dictionary" });
    await expect(phrase).toBeVisible();
    await expect(phrase.getByText("(phrasal v)")).toBeVisible();
    await expect(phrase.getByText(/^past (participle|tense) of carry out$/)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(phrase).toBeHidden();
  }
  // "switched off": its device meaning, not the idiom "to lose interest".
  await clickText(page, "switched off after midnight", "off");
  const off = page.getByRole("dialog", { name: "switched off: Quick dictionary" });
  await expect(off.getByText(/^To stop or disable a device/)).toBeVisible();
  await page.keyboard.press("Escape");

  // The switch turns it off: a tap on the word no longer opens a card.
  await page.getByRole("switch", { name: "Quick dictionary (tap a word)" }).first().click();
  await word.click();
  await expect(page.getByRole("dialog", { name: /Quick dictionary/ })).toBeHidden();
  await page.getByRole("switch", { name: "Quick dictionary (tap a word)" }).first().click();

  // Editors find the word and give it their own Vietnamese.
  await page.goto(`${DASHBOARD}/dictionary`);
  await expect(page.getByRole("heading", { name: "Quick dictionary", level: 1 })).toBeVisible();
  await page.getByLabel("Find a word").fill("disrupt");
  await page.getByRole("button", { name: "Find" }).click();
  const row = page.getByRole("listitem").filter({ has: page.getByText("disrupt", { exact: true }) });
  await row.getByRole("button", { name: "Edit" }).click();
  await row.getByLabel("Vietnamese").fill("làm gián đoạn, phá vỡ");
  await row.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved “disrupt”: every lesson shows the change.")).toBeVisible();
  await expect(row.getByText("làm gián đoạn, phá vỡ")).toBeVisible();
});
