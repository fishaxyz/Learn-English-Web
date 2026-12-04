import { expect, test, type Page } from "@playwright/test";
import {
  addQuestion,
  DASHBOARD,
  EDITOR,
  goToStep,
  makeTestVoiceover,
  publishNow,
  saveAndEdit,
  signIn,
  WEBSITE,
} from "./helpers";

const TEXT =
  "Artificial light at night disrupted migratory birds across the coast. Scientists say habitat loss is only the tip " +
  "of the iceberg, and conservation groups now rely on volunteers to count the birds every spring.";

const SHEET = `A. Vocabulary
1. disrupt (v) – làm gián đoạn
to stop something from continuing in its normal way
C. Idioms
2. the tip of the iceberg (idiom) – phần nổi của tảng băng
a small part of a bigger problem`;

/** The middle of a word in the learner's article, on screen. */
async function placeOf(page: Page, word: string) {
  await page.locator("#panel-article").getByText(word, { exact: false }).first().scrollIntoViewIfNeeded();
  const place = await page.evaluate((w) => {
    const root = document.getElementById("panel-article");
    if (!root) return null;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const at = (n.textContent ?? "").indexOf(w);
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(n, at);
      range.setEnd(n, at + w.length);
      const box = range.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    }
    return null;
  }, word);
  expect(place).not.toBeNull();
  return place!;
}

// Step 2 (ADR 0031): the vocabulary file's items, and the AI's suggestions once approved, are highlighted in the
// script; learners see approved items highlighted in the article, and a tap opens the item's card. This stack's AI
// is the fixed fake (TRANSLATION_PROVIDER=fake): it suggests the passage's two longest new words.
test("vocabulary from the file and the AI is highlighted in the script and in the learner's article", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const slug = `marks-${Date.now().toString(36)}`;
  const title = `Marks ${slug.slice(6)}`;
  await signIn(page, EDITOR);
  await page.goto(`${DASHBOARD}/lessons/new`);
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Web address").fill(slug);
  await page.getByLabel("Level").selectOption("B2");
  await page.getByLabel("Lesson text").click();
  await page.keyboard.type(TEXT);
  await saveAndEdit(page, title);
  await goToStep(page, "Vocabulary");

  // Only two cards: the file, and the AI.
  const step = page.locator("#vocabulary");
  await expect(step.getByRole("heading", { level: 3 })).toHaveText([
    "Upload Vocabulary File",
    "Suggested Lexical by AI",
  ]);
  const file = step.getByRole("region", { name: "Upload Vocabulary File" });
  await file.getByLabel("Choose a file (.txt or .docx)").setInputFiles({
    name: "vocabulary.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(SHEET),
  });
  await file.getByRole("button", { name: "Add the sheet" }).click();
  await expect(file.getByText("Added 2 items.")).toBeVisible();
  await file.getByText("disrupt", { exact: true }).click();
  await file.getByRole("button", { name: "Approve “disrupt”" }).click();
  await expect(file.getByText("1 approved · 1 to check")).toBeVisible();

  // The AI suggests more; approved ones join the lesson's vocabulary, removed ones go.
  const ai = step.getByRole("region", { name: "Suggested Lexical by AI" });
  await ai.getByRole("button", { name: "Suggest with AI" }).click();
  await expect(ai.getByText("conservation", { exact: true })).toBeVisible({ timeout: 90_000 });
  await expect(ai.getByText("2 items to check.", { exact: false })).toBeVisible();
  await ai.getByText("conservation", { exact: true }).click();
  await ai.getByRole("button", { name: "Approve “conservation”" }).click();
  await expect(file.getByText("2 approved · 1 to check")).toBeVisible();
  await ai.getByText("artificial", { exact: true }).click();
  await ai.getByRole("button", { name: "Remove “artificial”" }).click();
  await expect(ai.getByText("Nothing waiting", { exact: false })).toBeVisible();

  // In the script: approved items solid, the one still to check dashed.
  await goToStep(page, "Script");
  const script = page.getByLabel("Lesson text");
  await expect(script.locator(".lexical-highlight:not(.lexical-highlight-draft)")).toHaveText([
    "disrupted",
    "conservation",
  ]);
  await expect(script.locator(".lexical-highlight-draft")).toHaveText(["the tip of the iceberg"]);

  // Publish (a voice-over and a question are needed too).
  await makeTestVoiceover(page);
  await addQuestion(page, "Artificial light helped the birds.", "FALSE");
  await publishNow(page);

  // Learners: approved items are highlighted in their kind's colour; the draft isn't. A tap opens the card.
  await page.goto(`${WEBSITE}/reading/${slug}`);
  await expect
    .poll(() => page.evaluate(() => [...CSS.highlights.keys()].filter((k) => k.startsWith("lexical-")).sort()))
    .toEqual(["lexical-keyword"]);
  const { x, y } = await placeOf(page, "disrupted");
  await page.mouse.click(x, y);
  const card = page.getByRole("dialog", { name: "disrupt: Keyword" });
  await expect(card).toBeVisible();
  await expect(card.getByText("làm gián đoạn")).toBeVisible();
  await expect(card.getByText("to stop something from continuing in its normal way")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
});
