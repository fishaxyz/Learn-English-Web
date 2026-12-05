import { expect, test, type Locator } from "@playwright/test";
import {
  addQuestion,
  DASHBOARD,
  EDITOR,
  linkWord,
  makeTestVoiceover,
  signIn,
  WEBSITE,
  saveAndEdit,
  publishNow,
  goToStep,
  applyTranslation,
  openReadingSettings,
  closeReadingSettings,
} from "./helpers";

// An admin (here the owner) writes an essay and publishes it in one step, without the review queue.
/** Where an element is on screen; fails if it isn't shown. */
async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("not on screen");
  return box;
}

test("an admin publishes an essay with Publish now", async ({ page }) => {
  test.setTimeout(120_000);
  const slug = `essay-${Date.now().toString(36)}`;
  const title = `Morning Routines ${slug.slice(6)}`;
  await signIn(page, EDITOR);
  await page.goto(`${DASHBOARD}/lessons/new`);
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Web address").fill(slug);
  await saveAndEdit(page, title);

  await page.getByLabel("Lesson text").click();
  await page.keyboard.type("Many people drink coffee before their commute. Others go for a run.");
  await linkWord(page, "commute");
  await page.getByRole("button", { name: "Save script" }).click();
  await expect(page.getByRole("button", { name: "Script saved" })).toBeVisible();
  // The Vietnamese translation and the grammar, from Apply (ADR 0035).
  await applyTranslation(page);

  // Saved, but not finished: Publish now waits for the voice-over and the questions.
  await goToStep(page, "Publish");
  await expect(page.getByRole("button", { name: "Publish now" })).toBeDisabled();
  await makeTestVoiceover(page);
  await addQuestion(page, "Everyone goes for a run.", "FALSE");

  await publishNow(page);

  await page.goto(`${WEBSITE}/reading/${slug}`);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(page.getByText("Many people drink coffee before their commute.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Listen", exact: true })).toBeVisible();

  // Tapping a sentence plays just that sentence, from where it starts in the voice-over.
  await expect(page.getByText("Tap any sentence to hear it.")).toBeVisible();
  // The hint and the article's switches share the line right under the listening bar: hint left, switches right.
  const hintBox = await boxOf(page.getByText("Tap any sentence to hear it."));
  const switchBox = await boxOf(page.getByRole("switch", { name: "Translation" }));
  const listenBox = await boxOf(page.getByRole("button", { name: "Listen", exact: true }));
  expect(hintBox.y).toBeGreaterThan(listenBox.y + listenBox.height);
  expect(switchBox.x).toBeGreaterThan(hintBox.x + hintBox.width);
  expect(Math.abs(switchBox.y + switchBox.height / 2 - (hintBox.y + hintBox.height / 2))).toBeLessThan(16);
  /** Where a word of the lesson text is on screen. */
  const pointAt = (word: string) =>
    page
      .locator("p[data-block-id]")
      .first()
      .evaluate((p, w) => {
        const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
          const at = node.data.indexOf(w);
          if (at < 0) continue;
          const range = document.createRange();
          range.setStart(node, at + 1);
          range.setEnd(node, at + 2);
          const r = range.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        }
        throw new Error(`"${w}" isn't in the text`);
      }, word);
  const audio = page.locator("audio");
  const time = () => audio.evaluate((a: HTMLAudioElement) => a.currentTime);
  const paused = () => audio.evaluate((a: HTMLAudioElement) => a.paused);
  // Published audio has a lasting link, so a cached page never holds an expired one.
  await expect(audio).toHaveAttribute("src", /\/media\/published\/[0-9a-f-]{36}\.(mp3|wav)$/);

  // The first sentence plays, then stops before the second one starts (the test voice speaks 60 ms per character:
  // "Others" starts about 2.8 s in).
  const first = await pointAt("people");
  await page.mouse.click(first.x, first.y);
  await expect.poll(paused).toBe(false);
  await expect.poll(paused, { timeout: 10_000 }).toBe(true);
  expect(await time()).toBeGreaterThan(1.5);
  expect(await time()).toBeLessThan(3.0);

  // The second sentence plays from where it starts.
  const second = await pointAt("Others");
  await page.mouse.click(second.x, second.y);
  await expect.poll(time).toBeGreaterThan(2.5);

  // Read-along follows word by word by default; Reading settings switches it to the whole sentence.
  /** The text the read-along highlight is on right now. */
  const lit = (name: string) =>
    page.evaluate((n) => {
      const h = (CSS as unknown as { highlights: Map<string, Set<Range>> }).highlights.get(n);
      return h ? [...h].map((r) => r.toString()).join(" ") : "";
    }, name);
  await expect.poll(() => lit("read-along")).toMatch(/^\w+[.,]?$/);
  // Reading settings float over the page from the ⚙️ button (no side panel): the text keeps the whole width.
  await expect(page.getByRole("complementary")).toHaveCount(0);
  const highlightChoice = (await openReadingSettings(page)).getByRole("radiogroup", {
    name: "Highlight while listening",
  });
  await highlightChoice.getByRole("radio", { name: "Sentence by sentence" }).click();
  await expect(highlightChoice.getByRole("radio", { name: "Sentence by sentence" })).toHaveAttribute(
    "aria-checked",
    "true"
  );
  await closeReadingSettings(page);
  await page.mouse.click(second.x, second.y);
  await expect.poll(() => lit("read-along-sentence")).toBe("Others go for a run.");
  expect(await lit("read-along")).toBe("");

  // Combined: the sentence and the word in it. Only Reading settings changes the style (no button on the player).
  await expect(page.getByRole("button", { name: /highlight$/ })).toHaveCount(0);
  await openReadingSettings(page);
  await highlightChoice.getByRole("radio", { name: "Combined" }).click();
  await closeReadingSettings(page);
  await page.mouse.click(second.x, second.y);
  await expect.poll(() => lit("read-along-sentence")).toBe("Others go for a run.");
  await expect.poll(() => lit("read-along")).toMatch(/^\w+[.,]?$/);

  // Bilingual layout: the Vietnamese was made by Apply (ADR 0032, 0035; the test stack marks it "[VI] …"); other
  // languages show stand-ins. The lines sit outside the lesson text, so read-along still lights exactly the English.
  await page.goto(`${WEBSITE}/reading/${slug}?preview-translations`);
  await page.getByRole("switch", { name: "Translation" }).click();
  const standIn = page.getByText("[VI] Others go for a run.");
  await expect(standIn).toBeVisible();
  const again = await pointAt("Others");
  await page.mouse.click(again.x, again.y);
  await expect.poll(() => lit("read-along-sentence")).toBe("Others go for a run.");

  // Three display modes: on demand, under every sentence (the default), or under every paragraph.
  const settings = await openReadingSettings(page);
  const display = settings.getByRole("radiogroup", { name: "Display mode" });
  await expect(display.getByRole("radio")).toHaveText(["On demand", "Sentence by sentence", "Paragraph by paragraph"]);
  await display.getByRole("radio", { name: "On demand" }).click();
  await expect(standIn).toBeHidden(); // the change shows behind the open panel
  await closeReadingSettings(page);
  const tapAgain = await pointAt("Others");
  await page.mouse.click(tapAgain.x, tapAgain.y);
  await expect(standIn).toBeVisible();

  // The languages: Vietnamese, French and German.
  await openReadingSettings(page);
  await settings.getByRole("combobox", { name: "Translation language" }).selectOption("fr");
  await expect(page.getByText("[French translation of “Others go for a run.”]")).toBeVisible();

  // The translation colour: #1f4e8c by default, changeable in Reading settings (seen live behind the panel).
  const translated = page.getByText("[French translation of “Others go for a run.”]");
  await expect(translated).toHaveCSS("color", "rgb(31, 78, 140)");
  await settings.getByRole("radio", { name: "#1e6b4f" }).click();
  await expect(translated).toHaveCSS("color", "rgb(30, 107, 79)");
  await settings.getByRole("button", { name: "Reset" }).click();
  await expect(translated).toHaveCSS("color", "rgb(31, 78, 140)");
  // ✕ closes it too.
  await settings.getByRole("button", { name: "Close reading settings" }).click();
  await expect(settings).toBeHidden();

  // Speed is a Slow | Natural toggle: Natural to start, Slow plays at 0.75×.
  const speed = page.getByRole("radiogroup", { name: "Speed" });
  await expect(speed.getByRole("radio", { name: "Natural" })).toHaveAttribute("aria-checked", "true");
  await speed.getByRole("radio", { name: "Slow" }).click();
  await expect(speed.getByRole("radio", { name: "Slow" })).toHaveAttribute("aria-checked", "true");
  expect(await page.evaluate(() => document.querySelector("audio")?.playbackRate)).toBe(0.75);
  await speed.getByRole("radio", { name: "Natural" }).click();

  // The listen bar has no Repeat button.
  await expect(page.getByRole("button", { name: /^Repeat/ })).toHaveCount(0);
});
