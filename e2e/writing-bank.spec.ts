import { expect, test } from "@playwright/test";
import { DASHBOARD, EDITOR, signIn, WEBSITE } from "./helpers";

// The writing bank (ADR 0027). Learners' Writing check tests rely on A2 having no bank questions: use other levels. The e2e worker drafts with the fixed fake (TRANSLATION_PROVIDER=fake), so no language
// model is called. A topic unique to this run makes the fake's questions new each time.

/**
 * A topic unique to this run, in two random words: the test database keeps earlier runs' questions, and a topic that
 * differed by one word would make this run's questions look like rewordings of theirs.
 */
const uniqueTopic = () => {
  const word = () => Math.random().toString(36).slice(2, 8);
  return `${word()} ${word()}`;
};

test("an admin makes, approves and completes a bank question, and learners get it with its hints and samples", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const topic = uniqueTopic();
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
  // By the question's own text (a flag on another row may quote it).
  const row = (text: string) => list.getByRole("listitem").filter({ has: page.getByText(text, { exact: true }) });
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
  // The level's questions are listed without asking.
  await page.getByRole("list", { name: "C1 questions" }).getByRole("button", { name: kept }).click();
  await expect(page.getByTestId("writing-question")).toHaveText(kept);
  // The list folds away; browsing it again shows the chosen question marked.
  const c1 = page.getByRole("list", { name: "C1 questions" });
  await expect(c1).toHaveCount(0);
  const browse = page.getByRole("button", { name: "📚 Browse the question list" });
  await expect(browse).toHaveAttribute("aria-pressed", "false");
  await browse.click();
  await expect(browse).toHaveAttribute("aria-pressed", "true");
  await expect(c1.getByRole("button", { name: kept })).toHaveAttribute("aria-current", "true");
  await browse.click(); // the same toggle folds it again
  await expect(c1).toHaveCount(0);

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

test("hints and samples chosen with the questions are made and approved when a question is approved", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const topic = uniqueTopic();
  const kept = `What do you enjoy most about ${topic}?`;
  const other = `How has ${topic} changed in your life?`;

  await signIn(page, EDITOR);
  await page.goto(`${DASHBOARD}/writing-bank`);
  const make = page.getByRole("region", { name: "Make questions" });
  await make.getByRole("radio", { name: "B2" }).click();
  await make.getByLabel("How many").fill("2");
  await make.getByLabel("Topic (optional)").fill(topic);
  const options = make.getByRole("group", { name: "When I approve a question, also make" });
  await expect(options.getByLabel(/Approve them automatically/)).toBeDisabled(); // nothing to approve yet
  await options.getByLabel("French").check();
  await options.getByLabel("Sample answers").check();
  await options.getByLabel(/Approve them automatically/).check();
  await make.getByRole("button", { name: "Make questions" }).click();
  await expect(page.getByText("New questions are ready to check.")).toBeVisible({ timeout: 60_000 });

  const list = page.getByRole("list", { name: "Questions" });
  // By the question's own text (a flag on another row may quote it).
  const row = (text: string) => list.getByRole("listitem").filter({ has: page.getByText(text, { exact: true }) });
  await expect(row(kept)).toContainText("On approval: hints in French and sample answers, approved automatically");

  // Reword the other one so it looks like the first: it's flagged for the admin to judge.
  await row(other).getByRole("button", { name: "Edit" }).click();
  await list.getByLabel("Question").fill(`What do you like most about ${topic}?`);
  await list.getByRole("button", { name: "Save" }).click();
  await expect(row(`What do you like most about ${topic}?`).getByTestId("looks-like")).toContainText(
    `Looks like “${kept}” (to check,`
  );

  // The options are remembered for next time.
  await page.reload();
  await expect(options.getByLabel("French")).toBeChecked();
  await expect(options.getByLabel("Vietnamese")).not.toBeChecked();

  // Approving starts them; they come back approved, with no check.
  await row(kept).getByRole("button", { name: "Approve" }).click();
  await page.getByRole("tab", { name: /^Approved/ }).click();
  await row(kept).getByRole("link", { name: "Open" }).click();
  await expect(page.getByText("Made on approval: hints in French and sample answers")).toBeVisible();
  const hints = page.getByRole("region", { name: "Hints" });
  await expect(hints.getByRole("tab", { name: "French ✓" })).toBeVisible({ timeout: 60_000 });
  await expect(hints.getByRole("tab", { name: "Vietnamese" })).toBeVisible(); // not asked for
  const samples = page.getByRole("region", { name: "Sample answers" });
  await expect(samples.getByText("Approved", { exact: true })).toBeVisible({ timeout: 60_000 });

  // A learner reading in French gets them straight away.
  await page.addInitScript(() =>
    window.localStorage.setItem("learn-english-web:reading-prefs", JSON.stringify({ language: "fr" }))
  );
  await page.goto(`${WEBSITE}/writing`);
  await page.getByRole("radiogroup", { name: "Level" }).getByRole("radio", { name: "B2" }).click();
  // The level's questions are listed without asking.
  await page.getByRole("list", { name: "B2 questions" }).getByRole("button", { name: kept }).click();
  const panel = page.getByRole("group").filter({ hasText: "Need ideas? Show hints" });
  await panel.getByText("Need ideas? Show hints").click();
  await expect(panel.getByText("[FR] I usually...")).toBeVisible();
  await expect(page.getByText("See sample answers")).toBeVisible();
});

test("an admin filters what approved questions still need and completes them in batches", async ({ page }) => {
  test.setTimeout(180_000);
  const topic = uniqueTopic();
  const first = `What do you enjoy most about ${topic}?`;
  const second = `How has ${topic} changed in your life?`;

  await signIn(page, EDITOR);
  await page.goto(`${DASHBOARD}/writing-bank`);
  const make = page.getByRole("region", { name: "Make questions" });
  await make.getByRole("radio", { name: "B1" }).click();
  await make.getByLabel("How many").fill("2");
  await make.getByLabel("Topic (optional)").fill(topic);
  await make.getByRole("button", { name: "Make questions" }).click();
  await expect(page.getByText("New questions are ready to check.")).toBeVisible({ timeout: 60_000 });

  const list = page.getByRole("list", { name: "Questions" });
  const row = (text: string) => list.getByRole("listitem").filter({ has: page.getByText(text, { exact: true }) });
  const tools = page.getByRole("toolbar", { name: "Batch actions" });
  const choose = async () => {
    await row(first).getByRole("checkbox").check();
    await row(second).getByRole("checkbox").check();
  };

  // Approve both drafts at once.
  await choose();
  await expect(tools.getByText("2 chosen")).toBeVisible();
  await tools.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("2 questions approved.")).toBeVisible();

  // Approved B1 questions with no French hints yet: each filter is a tick box with its choice.
  const filters = page.getByRole("group", { name: "Filters" });
  const levelOn = filters.getByRole("checkbox", { name: "Level" });
  const whichLevel = filters.getByRole("combobox", { name: "Which level" });
  await expect(levelOn).not.toBeChecked();
  await expect(whichLevel).toHaveValue("ALL");
  await expect(whichLevel).toBeDisabled(); // only while ticked
  await levelOn.check();
  await whichLevel.selectOption("B1");
  await page.getByRole("tab", { name: /^Approved/ }).click();
  const hintsOn = filters.getByRole("checkbox", { name: "No hints in" });
  const hintLanguage = filters.getByRole("combobox", { name: "Which hint language" });
  const samplesOn = filters.getByRole("checkbox", { name: /No samples/ });
  await expect(hintLanguage).toHaveValue("vi"); // Vietnamese by default
  await expect(hintLanguage.locator("option")).toHaveText([
    /^Vietnamese \(\d+ missing\)$/,
    /^French \(\d+ missing\)$/,
    /^German \(\d+ missing\)$/,
  ]);
  // The bar has just the two things to do; hints are made in the chosen language.
  await expect(tools.getByRole("button")).toHaveText(["✨ Make Vietnamese hints", "✨ Make samples"]);
  await hintLanguage.selectOption("fr");
  await hintsOn.check();
  await expect(row(first)).toContainText("Hints: none");

  // French hints for both: approved automatically, and they leave the filter once made.
  await choose();
  await tools.getByRole("button", { name: "✨ Make French hints" }).click();
  await expect(page.getByText("2 questions getting hints (approved automatically).")).toBeVisible();
  await expect(row(first)).toHaveCount(0, { timeout: 60_000 });
  await expect(row(second)).toHaveCount(0, { timeout: 60_000 });
  await hintsOn.uncheck();
  await expect(row(first)).toContainText("French ✓");
  await expect(row(second)).toContainText("French ✓");

  // Sample answers the same way.
  await samplesOn.check();
  await expect(row(first)).toContainText("Samples: none");
  await choose();
  await tools.getByRole("button", { name: "✨ Make samples" }).click();
  await expect(page.getByText("2 questions getting sample answers (approved automatically).")).toBeVisible();
  await expect(row(first)).toHaveCount(0, { timeout: 60_000 });
  await expect(row(second)).toHaveCount(0, { timeout: 60_000 });
  await samplesOn.uncheck();
  await expect(row(first)).toContainText("Samples: approved");
  await expect(row(second)).toContainText("Samples: approved");
  // Making them again skips both: they have some now.
  await choose();
  await tools.getByRole("button", { name: "✨ Make samples" }).click();
  await expect(page.getByText(/0 questions getting sample answers .*; 2 skipped/)).toBeVisible();

  // Put them away, so learners' tests at this level don't get them.
  await row(first).getByRole("button", { name: "Archive" }).click();
  await expect(row(first)).toHaveCount(0);
  await row(second).getByRole("button", { name: "Archive" }).click();
  await expect(row(second)).toHaveCount(0);
});
