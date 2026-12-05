import { expect, test } from "@playwright/test";
import {
  textBox,
  addQuestion,
  DASHBOARD,
  EDITOR,
  hoverText,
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

const API = process.env.API_URL ?? "http://localhost:4400";

/** The lesson's words with Quick dictionary cards (the worker adds them after publishing). */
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

// Analysis Mode (ADRs 0019, 0032): the grammar tool makes each sentence's parts and clauses automatically when the
// script is saved, approved as they come, with the chunk translations and links after them; an editor can still
// correct a sentence. Learners turn Analysis Mode on to see the article coloured by part, clauses in brackets.
test("a lesson's analysis is made automatically, an editor corrects one, and learners see it in Analysis Mode", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const slug = `analysis-${Date.now().toString(36)}`;
  const title = `Analysis ${slug.slice(9)}`;
  await signIn(page, EDITOR);
  await page.goto(`${DASHBOARD}/lessons/new`);
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Web address").fill(slug);
  await saveAndEdit(page, title);
  await page.getByLabel("Lesson text").click();
  await page.keyboard.type("Her commute is long. She reads books when it is quiet.");
  await linkWord(page, "commute");
  await page.getByRole("button", { name: "Save script" }).click();
  await expect(page.getByRole("button", { name: "Script saved" })).toBeVisible();

  // Translation & grammar, made automatically from the saved script once Apply is pressed, in the Script step.
  await applyTranslation(page);
  const auto = page.locator("#translation-grammar");
  await expect(page.locator("#preparation-status")).toHaveText(/All done/);
  await auto.getByText("Review and edit").click();
  const section = page.locator("#analysis");
  await expect(section.getByText(/2 approved · 0 to check/)).toBeVisible();
  const first = section.getByRole("listitem", { name: "Sentence: Her commute is long." });
  const second = section.getByRole("listitem", { name: "Sentence: She reads books when it is quiet." });
  await expect(second.getByText("Adverbial clause · A")).toBeVisible();
  await expect(first.getByText("Auto-approved")).toBeVisible();

  // The editor corrects a part: "long" loses its part, then is marked as the Complement again.
  await first.getByRole("button", { name: "Correct" }).click();
  const long = first.getByRole("button", { name: "long", exact: true });
  await long.click();
  await long.click();
  await first.getByRole("button", { name: "No part" }).click();
  await expect(first.getByText("Edited")).toBeVisible();
  await long.click();
  await long.click();
  await first.getByRole("button", { name: "C · Complement" }).click();
  await first.getByRole("button", { name: "✓ Approve" }).click();
  await expect(section.getByText("Approved 1 sentence.")).toBeVisible();
  await expect(first.getByText("Approved", { exact: true })).toBeVisible();

  // Chunk by chunk (ADR 0021, 0038): the chunks got their own Vietnamese from the language model (the test stack marks
  // them "[VI] …"); the editor
  // can still change one.
  const chunks = page.locator("#translation").getByRole("region", { name: "Chunk by chunk" });
  await expect(chunks.getByText("2 approved · 0 to check · 0 not translated")).toBeVisible();
  await expect(chunks.getByRole("textbox", { name: "Vietnamese for “Her commute”" })).toHaveValue("[VI] Her commute");
  await chunks.getByRole("textbox", { name: "Vietnamese for “long”" }).fill("dài");
  await chunks.getByRole("button", { name: "Approve the chunks of “Her commute is long.”" }).click();
  await expect(chunks.getByRole("textbox", { name: "Vietnamese for “long”" })).toHaveValue("dài");

  // Chunk links (ADR 0022): each analysed chunk linked to its piece of the translation (the test stack's stand-in
  // repeats the English, so each chunk links to itself).
  const translation = page.locator("#translation");
  await expect(translation.getByLabel("Chunk links").first()).toContainText("Her commute → Her commute");

  await makeTestVoiceover(page);
  await addQuestion(page, "She reads on the bus.", "FALSE");
  await publishNow(page);
  await expect.poll(() => wordCount(slug), { timeout: 60_000 }).toBeGreaterThan(0);

  // The voice-over bar is the article's: only on the Article tab, and leaving it stops the sound.
  await page.goto(`${WEBSITE}/reading/${slug}`);
  const bar = page.getByRole("region", { name: "Listen to the text" });
  await expect(bar).toBeVisible();
  await bar.getByRole("button", { name: "Listen" }).click();
  await expect.poll(() => page.evaluate(() => document.querySelector("audio")?.paused)).toBe(false);
  await page.getByRole("tab", { name: /^Questions/ }).click();
  await expect(bar).toBeHidden();
  expect(await page.evaluate(() => document.querySelector("audio")?.paused)).toBe(true);
  await page.getByRole("tab", { name: "Article" }).click();
  await expect(bar).toBeVisible();

  // Learners: off by default; the switch colours the article and shows the legend.
  const article = page.locator("#panel-article");
  await expect(article.locator("sup")).toHaveCount(0);
  await page.getByRole("switch", { name: "Analysis Mode" }).click();
  // The legend starts folded, its title showing the five parts; it opens to explain them.
  const legend = page.locator("summary", { hasText: "Analysis Mode: what the colours mean" });
  await expect(legend).toBeVisible();
  await expect(legend.getByText("[S]")).toBeVisible();
  await expect(page.getByText("who or what does the action")).toBeHidden();
  await legend.click();
  await expect(page.getByText("who or what does the action")).toBeVisible();
  await expect(article.locator("sup", { hasText: /^S$/ }).first()).toBeVisible();
  await expect(article.getByText("Adverbial clause · A")).toBeVisible();
  const coloured = await page.evaluate(() => {
    const h = (CSS as unknown as { highlights?: Map<string, Set<Range>> }).highlights;
    return ["s", "v", "o", "c"].map((r) => [...(h?.get(`analysis-${r}`) ?? [])].map((range) => range.toString()));
  });
  expect(coloured).toEqual([["Her commute", "She", "it"], ["is", "reads", "is"], ["books"], ["long", "quiet"]]);

  // The Download tab has the passage in Analysis Mode, as PDF and Word (ADR 0019).
  await page.getByRole("tab", { name: /^Download/ }).click();
  await expect(page.getByText("The passage coloured by sentence parts")).toBeVisible();
  for (const ext of ["pdf", "docx"]) {
    const link = page.locator(`a[href$="/analysis.${ext}"]`);
    await expect(link).toHaveCount(1);
    const res = await page.request.get((await link.getAttribute("href")) ?? "");
    expect(res.status()).toBe(200);
  }
  await page.getByRole("tab", { name: "Article" }).click();

  // The choice is remembered, and turning it off removes the colours.
  await page.reload();
  await expect(page.locator("summary", { hasText: "Analysis Mode: what the colours mean" })).toBeVisible();
  await page.getByRole("switch", { name: "Analysis Mode" }).click();
  await expect(article.locator("sup")).toHaveCount(0);

  // Chunk by chunk is gone from the display modes (2026-12-05); Paragraph by paragraph is back.
  await page.getByRole("switch", { name: "Translation" }).click();
  await expect(
    (await openReadingSettings(page)).getByRole("radiogroup", { name: "Display mode" }).getByRole("radio")
  ).toHaveText(["On demand", "Sentence by sentence", "Paragraph by paragraph"]);
  await closeReadingSettings(page);

  // Sentence by sentence: pointing at a chunk lights up its piece of the sentence translation, and the other way.
  await (
    await openReadingSettings(page)
  )
    .getByRole("radiogroup", { name: "Display mode" })
    .getByRole("radio", { name: "Sentence by sentence" })
    .click();
  await closeReadingSettings(page);
  // Each lit link is in its chunk's Analysis colour: the highlight is named after the chunk's part.
  const lit = () =>
    page.evaluate(() => {
      const highlights = (CSS as unknown as { highlights?: Map<string, Set<Range>> }).highlights;
      return [...(highlights?.entries() ?? [])]
        .filter(([name]) => name.startsWith("translation-link"))
        .flatMap(([name, ranges]) => [...ranges].map((r) => `${name}:${r.toString()}`));
    });
  await hoverText(page, "Her commute is long", "commute");
  await expect.poll(lit).toEqual(["translation-link-s:Her commute", "translation-link-s:Her commute"]); // Subject: blue
  await page.mouse.move(5, 5);
  await expect.poll(lit).toEqual([]);
  await hoverText(page, "[VI] She reads books", "books");
  await expect.poll(lit).toEqual(["translation-link-o:books", "translation-link-o:books"]); // Object: green

  // Paragraph by paragraph: each paragraph's translation in one block after it, its sentences together; chunk links
  // still light up the right piece.
  await page.mouse.move(5, 5);
  await (
    await openReadingSettings(page)
  )
    .getByRole("radiogroup", { name: "Display mode" })
    .getByRole("radio", { name: "Paragraph by paragraph" })
    .click();
  await closeReadingSettings(page);
  const paragraphTranslations = article.locator("span[data-extra][lang]");
  await expect(paragraphTranslations).toHaveCount(await article.locator("p[data-block-id]").count());
  await expect(paragraphTranslations.first()).toContainText("[VI] She reads books");
  await expect(paragraphTranslations.first().locator("[data-translation]")).not.toHaveCount(0);
  await hoverText(page, "[VI] She reads books", "books");
  await expect.poll(lit).toEqual(["translation-link-o:books", "translation-link-o:books"]);

  // Chunk cards (ADR 0023), with the translation off. Opening them by hovering is turned off for now
  // (CHUNK_CARD_HOVER): resting the mouse on a word opens no card and lights nothing, and the hint doesn't offer it.
  await page.mouse.move(5, 5);
  await page.getByRole("switch", { name: "Translation" }).click();
  // The hint sits on the line under the listening bar, the switches beside it on the right.
  await expect(page.getByText("Point at (or tap) a phrase for its meaning.")).toHaveCount(0);
  await expect(page.getByText("Tap a phrase for its meaning.")).toBeHidden(); // a mouse can't tap
  await hoverText(page, "commute", "commute");
  await page.waitForTimeout(800); // longer than a hover card's wait
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await lit()).toEqual([]);

  // A tap on a touch screen still opens the chunk's card: the chunk, its part, and its piece of the sentence
  // translation; the chunk lights up in its part's colour.
  const phone = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  const tapPage = await phone.newPage();
  await tapPage.goto(page.url());
  await expect(tapPage.getByText("Tap a phrase for its meaning.")).toBeVisible();
  const word = await textBox(tapPage, "commute", "commute");
  await tapPage.touchscreen.tap(word.x, word.y);
  const card = tapPage.getByRole("dialog", { name: "Her commute: meaning" });
  await expect(card).toBeVisible();
  await expect(card.getByText("S · Subject")).toBeVisible();
  await expect(card.getByText("In Vietnamese")).toBeVisible();
  await expect(card.getByRole("button", { name: "▶ Play sentence" })).toBeVisible();
  await phone.close();

  // ⬇ Download, beside the switches: the article as it's shown, with what's switched on.
  await page.goto(page.url());
  const download = page.getByRole("button", { name: "Download", exact: true });
  const menu = page.getByRole("group", { name: "Download the article" });
  const pdfLink = menu.getByRole("link", { name: "PDF" });
  await download.click();
  await expect(menu.getByRole("listitem")).toHaveText(["✓The passage"]);
  expect(new URL((await pdfLink.getAttribute("href")) ?? "").search).toBe("");
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await page.getByRole("switch", { name: "Translation" }).click();
  await page.getByRole("switch", { name: "Analysis Mode" }).click();
  await download.click();
  await expect(menu.getByRole("listitem")).toHaveText([
    "✓The passage",
    "✓Vietnamese translation under each paragraph", // the display mode chosen above
    "✓Analysis Mode colours and letters",
  ]);
  const href = (await pdfLink.getAttribute("href")) ?? "";
  expect(new URL(href).searchParams.get("translation")).toBe("vi");
  expect(new URL(href).searchParams.get("analysis")).toBe("1");
  expect(new URL(href).searchParams.get("layout")).toBe("paragraph");
  expect(new URL(href).searchParams.get("color")).toBeNull(); // the default colour
  const file = await page.request.get(href);
  expect(file.status()).toBe(200);
  expect(file.headers()["content-disposition"]).toMatch(/-article-vi-analysis\.pdf"$/);
  await page.keyboard.press("Escape");
  await page.getByRole("switch", { name: "Analysis Mode" }).click();
  await page.getByRole("switch", { name: "Translation" }).click();

  // Shadowing (ADR 0024) is hidden for now; its check comes back with its switch.
  await expect(page.getByRole("switch", { name: "Shadowing" })).toHaveCount(0);
  // await page.getByRole("switch", { name: "Translation" }).click();
  // await expect(article.getByText("[VI] Her commute is long.", { exact: false })).toBeVisible();
  // await page.getByRole("switch", { name: "Shadowing" }).click();
  // await expect(article.getByText("Shadowing: tap a sentence to hear it, then say it aloud.")).toBeVisible();
  // await expect(article.getByText("[VI] Her commute is long.", { exact: false })).toBeHidden();
  // await expect(page.getByRole("switch", { name: "Translation" })).toHaveAttribute("aria-checked", "false");
  // await hoverText(page, "commute", "commute");
  // await page.waitForTimeout(800);
  // await expect(page.getByRole("dialog")).toHaveCount(0);
  // expect(await lit()).toEqual([]);
  // await clickText(page, "books", "books");
  // await expect.poll(() => page.evaluate(() => document.querySelector("audio")?.paused)).toBe(false);
  // await page.getByRole("switch", { name: "Shadowing" }).click();
  // await expect(article.getByText("[VI] Her commute is long.", { exact: false })).toBeVisible();
});
