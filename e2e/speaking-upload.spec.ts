import { expect, test } from "@playwright/test";
import { DASHBOARD, EDITOR, signIn, WEBSITE } from "./helpers";

// Speaking question packs (ADR 0042, update): an admin uploads a pack file; its questions arrive in Drafts with
// their hints and sample answers; approving one makes it live, and learners can open its hints.

test("an admin uploads a question pack, and learners see its hints and samples", async ({ page }) => {
  test.setTimeout(120_000);
  const tag = Math.random().toString(36).slice(2, 8);
  const first = `Do you work or are you a student (${tag})?`;
  const pack = `[Question 1] - ${first}
[Hints]:
Ideas to think about:
- Do I work, study, or do both?
You could start with: "I'm a student. I'm studying ... at ..." – Tôi là sinh viên.
Useful words and phrases:
- work full-time – làm việc toàn thời gian
Impressive sentence structures:
- I hope to + verb: "In the future, I hope to work as a programmer." – Trong tương lai, tôi hy vọng được làm lập trình viên.
[Samples 1]:
[Natural]: I'm a student. I study information technology (${tag}).
[Academic]: I am a university student (${tag}).
[Samples 2]:
[Natural]: I work full-time (${tag}).
[Academic]: I work full-time as a sales assistant (${tag}).

[Question 2] - What do you like about your hometown (${tag})?
[Samples 1]:
[Natural]: The people (${tag}).
[Academic]: What I like most is the people (${tag}).
`;

  await signIn(page, EDITOR);
  await page.goto(DASHBOARD);
  await page.getByRole("navigation", { name: "Dashboard" }).getByRole("link", { name: "Speaking Bank" }).click();
  const make = page.getByRole("region", { name: "Make questions" });
  await make.getByRole("button", { name: "📄 Upload a question pack" }).click();
  await make.locator('input[type="file"]').setInputFiles({
    name: "IELTS-Speaking_Band5.0_Part1_2Q.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(pack),
  });
  // Read and shown for a check; the level and part come from the file name.
  await expect(make.getByLabel("Level")).toHaveValue("B1");
  await expect(make.getByLabel("Part")).toHaveValue("PART_1");
  const listed = make.getByRole("list", { name: "Questions in the file" }).getByRole("listitem");
  await expect(listed).toHaveCount(2);
  await expect(listed.first()).toContainText("💡 hints · 2 sample sets");
  await make.getByRole("button", { name: "📄 Add 2 questions to Drafts" }).click();
  await expect(page.getByText("Added 2 questions to Drafts.")).toBeVisible();

  const card = page.getByRole("list", { name: "Questions" }).getByRole("listitem").filter({ hasText: first });
  await expect(card).toHaveCount(1);
  await card.getByText(/^💡 Hints/).click();
  await expect(card).toContainText("work full-time – làm việc toàn thời gian");
  await card.getByText(/^Sample answers · 2 sets/).click();
  await expect(card).toContainText(`I work full-time (${tag}).`);
  await card.getByRole("button", { name: "✓ Approve" }).click();
  await expect(card).toHaveCount(0);

  // Learners: B1, Part 1; the question has its hints and its two sets of samples.
  await page.goto(`${WEBSITE}/speaking`);
  await page.getByRole("group", { name: "Level" }).getByRole("button", { name: "B1" }).click();
  await page
    .getByRole("group", { name: "Part" })
    .getByRole("button", { name: /^Part 1/ })
    .click();
  await page.getByRole("button", { name: "Browse the questions" }).click();
  await page.getByRole("list", { name: "Questions" }).getByRole("button", { name: first }).click();
  const question = page.getByRole("article");
  await question.getByRole("tab", { name: "💡 Hints" }).click();
  await expect(question.getByRole("region", { name: "Useful words and phrases" })).toContainText("work full-time");
  await expect(question.getByRole("region", { name: "Impressive sentence structures" })).toContainText(
    "In the future, I hope to work as a programmer."
  );
  // One tab at a time: the sample answers replace the hints.
  await question.getByRole("tab", { name: "💬 Sample answers" }).click();
  await expect(question.getByText("Sample 1 of 2")).toBeVisible();
  await expect(question.getByRole("region", { name: "Useful words and phrases" })).toBeHidden();
  await expect(question.getByRole("tab", { name: "💬 Sample answers" })).toHaveAttribute("aria-selected", "true");

  // Build your own answer: ideas line by line, turned into a finished answer (the test stack's stand-in model).
  await question.getByRole("tab", { name: "🤖 Build your answer with AI" }).click();
  await question
    .getByLabel("Your ideas")
    .fill("- I work full time as a developer website\n- Sometime I feel exhausted");
  await expect(question.getByText("2 ideas · up to 12")).toBeVisible();
  await question.getByRole("button", { name: "✨ Build my answer" }).click();
  const finished = question.getByRole("region", { name: "Your finished answer" });
  await expect(finished).toContainText(
    "Well, I work full time as a developer website. Sometime I feel exhausted. (B1, part 1)",
    { timeout: 30_000 }
  );
  await expect(finished).toContainText("A full stop ends the sentence.");
  await expect(finished).toContainText("Give a reason or an example for each idea.");
});
