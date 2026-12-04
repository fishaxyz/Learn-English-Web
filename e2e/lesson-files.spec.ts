import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { DASHBOARD, EDITOR, makeTestVoiceover, saveAndEdit, signIn, WEBSITE, publishNow, goToStep } from "./helpers";

const fixture = (name: string) => ({
  name,
  mimeType: "text/plain",
  buffer: readFileSync(join(__dirname, "../apps/dashboard/test/fixtures", name)),
});

// A lesson from its three files (ADR 0012): the script (its keywords bold), the questions with their answer key, and the vocabulary
// sheet. Each is read in the browser into the editor's own fields; the editor checks and saves as usual.
test("an editor makes a lesson from its script, questions and vocabulary files", async ({ page }) => {
  test.setTimeout(150_000);
  const slug = `files-${Date.now().toString(36)}`;
  const title = `Files ${slug.slice(6)}`;
  await signIn(page, EDITOR);
  await page.goto(`${DASHBOARD}/lessons/new`);
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Web address").fill(slug);
  await saveAndEdit(page, title);

  // The script: paragraphs without letters or bold marks; the empty summary is filled, the title kept.
  // The text is still empty, so the file fills it without asking.
  await page.getByLabel("Choose a script file (.txt or .docx)").setInputFiles(fixture("vanishing-dark-reading.txt"));
  await expect(
    page.getByText(
      "Read 7 paragraphs from “vanishing-dark-reading.txt” (and the summary). Check the text, then save it."
    )
  ).toBeVisible();
  await expect(page.getByLabel("Title")).toHaveValue(title);
  await expect(page.getByLabel("Summary")).toHaveValue("How artificial light at night is reshaping the natural world");
  const text = page.getByLabel("Lesson text");
  await expect(text).toContainText("For most of the Earth's history");
  await expect(text).not.toContainText("**");
  // The keywords the file marks **like this** are bold.
  await expect(text.locator("strong", { hasText: "rely on" })).toBeVisible();
  await expect(text.locator("strong")).toHaveCount(25);
  await page.getByRole("button", { name: "Save script" }).click();
  await expect(page.getByRole("button", { name: "Script saved" })).toBeVisible();

  // The questions: three sets, answers from the key.
  await goToStep(page, "Question bank");
  await page
    .getByLabel("Choose a questions file (.txt or .docx)")
    .setInputFiles(fixture("vanishing-dark-questions.txt"));
  await expect(
    page.getByText("Read 13 questions in 3 sets from “vanishing-dark-questions.txt”. Check them, then save.")
  ).toBeVisible();
  await expect(page.getByLabel("Set title").nth(2)).toHaveValue("Questions 10–13: Reducing light pollution");
  await page.getByRole("button", { name: "Save exercises" }).click();
  await expect(page.getByRole("button", { name: "Exercises saved" })).toBeVisible();

  // The vocabulary sheet.
  await goToStep(page, "Vocabulary");
  await page.locator("#vocabulary").getByRole("radio", { name: "Upload Vocabulary File" }).click();
  const section = page.locator("#vocabulary");
  await section.getByLabel("Choose a file (.txt or .docx)").setInputFiles(fixture("vanishing-dark-vocabulary.txt"));
  await section.getByRole("button", { name: "Add the sheet" }).click();
  await expect(section.getByText("Added 30 items.")).toBeVisible();
  await section.getByRole("button", { name: "✓ Approve all drafts (30)" }).click();
  await expect(section.getByText("30 approved · 0 to check")).toBeVisible();

  await makeTestVoiceover(page);
  await publishNow(page);

  // Learners: the article shows the keywords in bold.
  await page.goto(`${WEBSITE}/reading/${slug}`);
  await expect(page.locator("#panel-article strong", { hasText: "disrupted" })).toBeVisible();

  // Learners download the Reading test, the answer key and the vocabulary (in their language), as PDF or Word,
  // from the Download tab: a card per file, each with a preview.
  await page.getByRole("tab", { name: /^Download/ }).click();
  const readingCard = page.getByRole("listitem", { name: "Reading test" });
  await readingCard.getByRole("button", { name: "👁 Preview" }).click();
  await expect(readingCard.getByTitle("Reading test preview")).toHaveAttribute("src", /\/reading-test\.pdf\?inline=1$/);
  await readingCard.getByRole("button", { name: "Close preview" }).click();
  await expect(readingCard.getByTitle("Reading test preview")).toHaveCount(0);
  for (const name of ["Reading test, PDF", "Reading test, Word", "Answer key, PDF", "Vocabulary, Word"]) {
    await expect(page.getByRole("link", { name })).toBeVisible();
  }
  await expect(page.getByText(/Meanings and translations in Vietnamese/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Vocabulary, PDF" })).toHaveAttribute(
    "href",
    /\/vocabulary\.pdf\?language=vi$/
  );
  const [paper] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Reading test, PDF" }).click(),
  ]);
  expect(paper.suggestedFilename()).toBe(`${slug}-reading-test.pdf`);
  const [vocabulary] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Vocabulary, Word" }).click(),
  ]);
  expect(vocabulary.suggestedFilename()).toBe(`${slug}-vocabulary-vi.docx`);
  await page.getByRole("tab", { name: "Article" }).click();
  await expect(page.getByRole("link", { name: "Answer key, PDF" })).toBeHidden();

  // Learners: three sets (4 + 5 + 4 marks); the summary's explanations show after checking.
  await page.goto(`${WEBSITE}/reading/${slug}`);
  await page.getByRole("tab", { name: /^Questions/ }).click();
  await expect(page.getByRole("button", { name: "Check answers" })).toHaveCount(3);
  await page.getByRole("button", { name: "Check answers" }).nth(2).click();
  await expect(page.getByText("You scored 0 out of 4.")).toBeVisible();
  await expect(page.getByText(/chấp nhận cả “downward”/)).toBeVisible();
});

// A labelled script file (ADR 0030) fills Title, Summary and the Topic list; a file without a topic leaves it empty.
test("a labelled script file picks the topic from its Topic line", async ({ page }) => {
  await signIn(page, EDITOR);
  await page.goto(`${DASHBOARD}/lessons/new`);
  const file = (name: string, text: string) => ({ name, mimeType: "text/plain", buffer: Buffer.from(text) });
  const picker = page.getByLabel("Choose a script file (.txt or .docx)");
  await picker.setInputFiles(
    file(
      "grief.txt",
      "Title: Grief Beyond Our Species\nTopic: Animal Behaviour\nSummary: Do animals grieve?\nPassage:\nA   Dolphins carry their calves.\nB   Elephants stand over bones."
    )
  );
  await expect(page.getByLabel("Title")).toHaveValue("Grief Beyond Our Species");
  await expect(page.getByLabel("Summary")).toHaveValue("Do animals grieve?");
  await expect(page.getByLabel("Topic")).toHaveValue("animal-behaviour");
  await expect(page.getByLabel("Lesson text").locator("p")).toHaveText([
    "Dolphins carry their calves.",
    "Elephants stand over bones.",
  ]);

  // Another file, without a Topic line: the topic is emptied (the text is replaced after asking).
  page.once("dialog", (d) => void d.accept());
  await picker.setInputFiles(file("plain.txt", "Title: Bees\nPassage:\nBees dance."));
  await expect(page.getByLabel("Topic")).toHaveValue("");
});
