import { expect, test } from "@playwright/test";
import { DASHBOARD, EDITOR, signIn, WEBSITE } from "./helpers";

// The writing bank (ADR 0027). The e2e worker drafts with the fixed fake (TRANSLATION_PROVIDER=fake), so no language
// model is called. A topic unique to this run makes the fake's questions new each time.

test("an admin makes, approves and completes a bank question, and learners get it with its hints and samples", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const topic = `e2e ${Date.now().toString(36)}`;
  const kept = `What do you enjoy most about ${topic}?`;
  const rejected = `How has ${topic} changed in your life?`;

  await signIn(page, EDITOR);
  await page.goto(DASHBOARD);
  await page.getByRole("navigation", { name: "Dashboard" }).getByRole("link", { name: "Writing Bank" }).click();
  await expect(page.getByRole("heading", { name: "Writing Bank", level: 1 })).toBeVisible();

  // Ask the local AI for two C1 questions on the topic; they arrive as drafts to check.
  const make = page.getByRole("region", { name: "Make questions" });
  await make.getByRole("radio", { name: "C1" }).click();
  await make.getByLabel("How many").fill("2");
  await make.getByLabel("Topic (optional)").fill(topic);
  await make.getByRole("button", { name: "Make questions" }).click();
  await expect(page.getByText("New questions are ready to check.")).toBeVisible({ timeout: 60_000 });

  const list = page.getByRole("list", { name: "Questions" });
  const row = (text: string) => list.getByRole("listitem").filter({ hasText: text });
  await expect(row(kept)).toBeVisible();
  await expect(row(rejected)).toBeVisible();

  // Reject one; approve the other.
  await row(rejected).getByRole("button", { name: "Reject" }).click();
  await expect(row(rejected)).toHaveCount(0);
  await row(kept).getByRole("button", { name: "Approve" }).click();
  await expect(row(kept)).toHaveCount(0); // it's moved to Approved

  await page.getByRole("tab", { name: /^Approved/ }).click();
  await expect(row(kept)).toContainText("Hints: none");
  await row(kept).getByRole("link", { name: "Open" }).click();
  await expect(page.getByTestId("question-status")).toHaveText("Approved");

  // Hints in French: drafted, edited, approved.
  const hints = page.getByRole("region", { name: "Hints" });
  await hints.getByRole("tab", { name: "French" }).click();
  await expect(hints.getByText("No hints in French yet.")).toBeVisible();
  await hints.getByRole("button", { name: "✨ Make hints in French" }).click();
  const ideas = hints.getByLabel("Ideas to think about (one a line)");
  await expect(ideas).toHaveValue(/What do you do first\?/, { timeout: 60_000 });
  await expect(hints.getByLabel("Starter translation")).toHaveValue("[FR] I usually...");
  await expect(hints.getByText("To check")).toBeVisible();
  await ideas.fill("What do you like about it?\nWho do you do it with?");
  await hints.getByRole("button", { name: "Approve hints" }).click();
  await expect(page.getByText("Hints approved.")).toBeVisible();
  await expect(hints.getByRole("tab", { name: "French ✓" })).toBeVisible();

  // Sample answers: drafted, edited, approved.
  const samples = page.getByRole("region", { name: "Sample answers" });
  await samples.getByRole("button", { name: "✨ Make sample answers" }).click();
  const natural = samples.getByLabel(/Natural answer/);
  await expect(natural).toHaveValue("Honestly, I'd say it's great. (C1)", { timeout: 60_000 });
  await natural.fill("Honestly, it's my favourite thing to do at the weekend.");
  await samples.getByRole("button", { name: "Approve sample answers" }).click();
  await expect(page.getByText("Sample answers approved.")).toBeVisible();
  await expect(samples.getByText("Approved", { exact: true })).toBeVisible();

  // A learner reading in French browses the C1 questions and picks it: hints and samples are there at once.
  await page.addInitScript(() =>
    window.localStorage.setItem("learn-english-web:reading-prefs", JSON.stringify({ language: "fr" }))
  );
  await page.goto(`${WEBSITE}/writing`);
  await page.getByRole("radiogroup", { name: "Level" }).getByRole("radio", { name: "C1" }).click();
  await page.getByRole("button", { name: "📚 Browse questions" }).click();
  await page.getByRole("list", { name: "C1 questions" }).getByRole("button", { name: kept }).click();
  await expect(page.getByTestId("writing-question")).toHaveText(kept);
  await expect(page.getByRole("list", { name: "C1 questions" })).toHaveCount(0);

  const panel = page.getByRole("group").filter({ hasText: "Need ideas? Show hints" });
  await panel.getByText("Need ideas? Show hints").click();
  await expect(panel.getByText("Who do you do it with?")).toBeVisible(); // the approved edit, no waiting
  await expect(panel.getByText("Thinking of ideas")).toHaveCount(0);

  const answers = page.getByRole("group").filter({ hasText: "See sample answers" });
  await expect(answers.getByRole("article", { name: "Natural sample answer" })).toBeHidden();
  await answers.getByText("See sample answers").click();
  await expect(answers.getByRole("article", { name: "Natural sample answer" })).toContainText(
    "Honestly, it's my favourite thing to do at the weekend."
  );
  await expect(answers.getByRole("article", { name: "Academic sample answer" })).toContainText(
    "It can be argued that it is beneficial. (C1)"
  );

  // The answer box is for this question.
  await expect(page.getByLabel("Your answer")).toHaveValue("");
});
