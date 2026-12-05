import { expect, test } from "@playwright/test";
import { DASHBOARD, EDITOR, goToStep, saveAndEdit, signIn } from "./helpers";

// Sentence completion is shown as the paper prints it: each sentence its own numbered question (numbers running on
// from the sets before), with its own box. Other question types keep their layout.
test("sentence completion shows one numbered line and box per question, as in the questions file", async ({ page }) => {
  const slug = `sentences-${Date.now().toString(36)}`;
  const title = `Sentences ${slug.slice(10)}`;
  await signIn(page, EDITOR);
  await page.goto(`${DASHBOARD}/lessons/new`);
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Web address").fill(slug);
  await saveAndEdit(page, title);

  await goToStep(page, "Question bank");
  const file = [
    "Questions 1–2",
    "Do the following statements agree with the information given in the Reading Passage?",
    "TRUE if the statement agrees with the information",
    "FALSE if the statement contradicts the information",
    "NOT GIVEN if there is no information on this",
    "1. The pencil was created by a single inventor.",
    "2. Some mine workers were caught taking graphite home.",
    "Questions 3–4",
    "Complete the sentences below.",
    "Choose NO MORE THAN TWO WORDS from the passage for each answer.",
    "3. Farmers in Borrowdale used graphite to put marks on their __________.",
    "4. Conté made his pencil leads from a mixture of graphite and __________.",
    "ANSWER KEY",
    "1. FALSE",
    "2. NOT GIVEN",
    "3. sheep",
    "Explain: [B] the farmers' sheep",
    "4. clay",
  ].join("\n");
  await page
    .getByLabel("Choose a questions file (.txt or .docx)")
    .setInputFiles({ name: "pencil-questions.txt", mimeType: "text/plain", buffer: Buffer.from(file) });
  // In the editor, each sentence is its own question, numbered as in the file.
  const questions = page.locator("#questions");
  await expect(questions.getByRole("group", { name: /^Question \d+ · / })).toHaveText([
    /^Question 1 · True \/ False \/ Not Given/,
    /^Question 2 · True \/ False \/ Not Given/,
    /^Question 3 · Completion/,
    /^Question 4 · Completion/,
  ]);
  // A sentence completion's card: its statement with the blank, its answer, and its explanation, as in the file.
  const q3 = questions.getByRole("group", { name: /^Question 3 · / });
  await expect(q3.getByLabel("Statement")).toHaveValue(
    "Farmers in Borrowdale used graphite to put marks on their __________."
  );
  await expect(q3.getByRole("textbox", { name: /^Answer/ })).toHaveValue("sheep");
  await expect(q3.getByLabel("Explain (shown after checking)")).toHaveValue("Explain: [B] the farmers' sheep");
  // Editing the answer keeps the statement as it is.
  await q3.getByRole("textbox", { name: /^Answer/ }).fill("sheep|their sheep");
  await expect(q3.getByLabel("Statement")).toHaveValue(
    "Farmers in Borrowdale used graphite to put marks on their __________."
  );
  await page.getByRole("button", { name: "Save exercises" }).click();
  await expect(page.getByRole("button", { name: "Exercises saved" })).toBeVisible();

  // The preview shows the learner's layout.
  const lessonId = /\/lessons\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";
  await page.goto(`${DASHBOARD}/lessons/${lessonId}/preview`);
  const sentences = page.getByRole("group", { name: /^Question [34]: complete the sentence$/ });
  // Each line: its number, then the sentence with its box (the number's gap is layout, not a space).
  await expect(sentences.getByRole("listitem")).toHaveText([
    "3.Farmers in Borrowdale used graphite to put marks on their .",
    "4.Conté made his pencil leads from a mixture of graphite and .",
  ]);
  await expect(sentences.getByRole("textbox", { name: "Question 3" })).toBeVisible();
  await expect(sentences.getByRole("textbox", { name: "Question 4" })).toBeVisible();
  // True / False / Not Given keeps its own numbering.
  await expect(page.getByText("1. The pencil was created by a single inventor.")).toBeVisible();
});
