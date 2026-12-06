import { expect, test } from "@playwright/test";
import { DASHBOARD, EDITOR, signIn, WEBSITE } from "./helpers";

// Speaking (ADR 0042): an admin makes Part 2 questions (the e2e worker drafts with the fixed fake, no language model),
// approves one (its sample answers are made and approved automatically) and rejects the other; a learner then finds
// it on the Speaking page and compares the natural and academic sample answers.

// A fake microphone (Chromium's test tone), allowed without asking, for "Record your answer".
test.use({
  permissions: ["microphone"],
  launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
});

const uniqueTopic = () => {
  const word = () => Math.random().toString(36).slice(2, 8);
  return `${word()} ${word()}`;
};

test("an admin makes and approves speaking questions, and learners practise with their sample answers", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const topic = uniqueTopic();

  await signIn(page, EDITOR);
  await page.goto(DASHBOARD);
  await page.getByRole("navigation", { name: "Dashboard" }).getByRole("link", { name: "Speaking Bank" }).click();
  await expect(page.getByRole("heading", { name: "Speaking Bank", level: 1 })).toBeVisible();

  const make = page.getByRole("region", { name: "Make questions" });
  await make.getByLabel("Level").selectOption("C1");
  await make.getByLabel("Part").selectOption("PART_2");
  await make.getByLabel("How many").selectOption("2");
  await make.getByLabel("Topic (optional)").fill(topic);
  await make.getByLabel("Approve them automatically").check();
  await make.getByRole("button", { name: "✨ Make questions" }).click();

  // Two drafts arrive (the page refreshes itself while the AI works), each a card with its prompts.
  const list = page.getByRole("list", { name: "Questions" });
  const cards = list.getByRole("listitem").filter({ hasText: topic });
  await expect(cards).toHaveCount(2, { timeout: 60_000 });
  await expect(cards.first()).toContainText("You should say:");
  await expect(cards.first()).toContainText("and explain why you like it");
  const kept = (await cards.first().getByRole("paragraph").first().textContent()) ?? "";

  // Reject one, approve the other: its sample answers are made and approved on their own.
  page.once("dialog", (d) => void d.accept());
  await cards.nth(1).getByRole("button", { name: "Reject" }).click();
  await expect(cards).toHaveCount(1);
  await cards.first().getByRole("button", { name: "✓ Approve" }).click();
  await expect(cards).toHaveCount(0); // moved to Approved
  await page.getByRole("button", { name: /^Approved/ }).click();
  const approved = list.getByRole("listitem").filter({ hasText: topic });
  await expect(approved.getByText("Approved", { exact: true })).toBeVisible({ timeout: 60_000 });
  // Three sets, each a different way of answering: switch between them.
  await expect(approved.getByRole("tab")).toHaveText([/^Sample 1/, /^Sample 2/, /^Sample 3/]);
  await expect(approved.getByLabel("Natural")).toHaveValue("Well, honestly, I love it. (C1, sample 1)");
  await approved.getByRole("tab", { name: "Sample 3" }).click();
  await expect(approved.getByLabel("Natural")).toHaveValue("Well, honestly, I love it. (C1, sample 3)");

  // One voice reads all six answers (the test stack's voices are silent stand-ins), with a player for each answer.
  await approved.getByRole("button", { name: "🎙 Make voice…" }).click();
  const panel = approved.getByRole("group", { name: "Make voice" });
  await expect(panel).toContainText("One voice reads all 6 saved answers");
  await panel.locator('input[type="checkbox"][id^="voice-"]').first().check();
  page.once("dialog", (d) => void d.accept());
  await panel.getByRole("button", { name: "🎙 Make voice" }).click();
  await expect(approved.getByText(/^Voice: /)).toBeVisible({ timeout: 60_000 });
  await expect(approved.getByLabel("Natural answer, read aloud")).toBeVisible();
  await expect(approved.getByLabel("Academic answer, read aloud")).toBeVisible();

  // Translations: Vietnamese (ticked by default), made by the stand-in model ("[VI] …"), shown under each answer.
  await approved.getByRole("button", { name: "🌐 Translate…" }).click();
  await approved.getByRole("group", { name: "Translate" }).getByRole("button", { name: "🌐 Translate" }).click();
  await expect(approved.getByLabel("Vietnamese").first()).toHaveValue(/^\[VI\] Well, honestly, I love it\./, {
    timeout: 60_000,
  });

  // Each set shows its own voice-over and translations; making one set again resets just that set's.
  const status = approved.getByLabel("Voice-over and translations of this set");
  await expect(status).toContainText("Voice-over done");
  await expect(status).toContainText("Vietnamese translated");
  await approved.getByRole("button", { name: "✨ Make again…" }).click();
  await approved.getByRole("button", { name: "✨ Only Sample 3 (shown below)" }).click();
  await expect(status).toContainText("No voice-over", { timeout: 60_000 });
  await expect(status).toContainText("Not translated");
  await expect(approved.getByRole("tab", { name: "Sample 3" })).toHaveAttribute("aria-selected", "true");
  await approved.getByRole("tab", { name: "Sample 1" }).click();
  await expect(status).toContainText("Voice-over done");
  await expect(status).toContainText("Vietnamese translated");
  // The remade set goes back to draft: approve the sets again for learners.
  await approved.getByRole("button", { name: "✓ Approve all 3 sets" }).click();
  await expect(approved.getByText("Approved", { exact: true })).toBeVisible();

  // Learners: the Speaking page, C1, Part 2; pick it from the list; try first, then show the samples.
  await page.goto(`${WEBSITE}/speaking`);
  await page.getByRole("group", { name: "Level" }).getByRole("button", { name: "C1" }).click();
  await page
    .getByRole("group", { name: "Part" })
    .getByRole("button", { name: /^Part 2/ })
    .click();
  await page.getByRole("button", { name: "Browse the questions" }).click();
  await page.getByRole("list", { name: "Questions" }).getByRole("button", { name: kept }).click();
  const question = page.getByRole("article");
  await expect(question.getByRole("heading", { level: 2 })).toHaveText(kept);
  await expect(question.getByText("You should say:")).toBeVisible();
  await expect(question.getByText("Well, honestly, I love it.", { exact: false })).toBeHidden();
  // Record an answer and listen back (it stays in the browser).
  const recorder = question.getByRole("region", { name: "Record your answer" });
  await recorder.getByRole("button", { name: "🎙 Record your answer" }).click();
  await expect(recorder.getByText("Recording…")).toBeVisible();
  await page.waitForTimeout(1500);
  await recorder.getByRole("button", { name: "⏹ Stop" }).click();
  await expect(recorder.getByLabel("Your recorded answer")).toHaveAttribute("src", /^blob:/);
  await expect(recorder.getByRole("button", { name: "🎙 Record again" })).toBeVisible();
  await question.getByRole("tab", { name: "💬 Sample answers" }).click();
  await expect(question.getByText("Sample 1 of 3")).toBeVisible();
  await expect(question.getByRole("region", { name: "Natural sample answer" })).toContainText(
    "Well, honestly, I love it. (C1, sample 1)"
  );
  await expect(question.getByRole("region", { name: "Academic sample answer" })).toContainText(
    "I would say it is particularly rewarding. (C1, sample 1)"
  );
  // The translation in the learner's language (Vietnamese by default), under each answer, following the samples.
  await question.getByRole("button", { name: "🌐 Show translation (Vietnamese)" }).click();
  await expect(question.getByRole("region", { name: "Natural sample answer" })).toContainText(
    "[VI] Well, honestly, I love it. (C1, sample 1)"
  );
  // "Another sample" goes through the three sets, then back to the first.
  const another = question.getByRole("button", { name: "🔄 Another sample" });
  await another.click();
  await expect(question.getByText("Sample 2 of 3")).toBeVisible();
  await expect(question.getByRole("region", { name: "Natural sample answer" })).toContainText("(C1, sample 2)");
  await expect(question.getByRole("region", { name: "Natural sample answer" })).toContainText(
    "[VI] Well, honestly, I love it. (C1, sample 2)"
  );
  await another.click();
  await another.click();
  await expect(question.getByText("Sample 1 of 3")).toBeVisible();
  await expect(question.getByRole("region", { name: "Academic sample answer" })).toContainText("(C1, sample 1)");
  await expect(question.getByRole("button", { name: "🔊 Listen" })).toHaveCount(2);
  // Listen plays the recorded voice (a lasting link), not the browser's.
  const played = page.waitForRequest(/\/media\/words\/[0-9a-f-]{36}\.(wav|mp3)$/);
  await question.getByRole("button", { name: "🔊 Listen" }).first().click();
  const request = await played;
  // 200, or 206 when the browser asks for the audio in byte ranges.
  expect([200, 206]).toContain((await request.response())?.status());
});
