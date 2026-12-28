import { expect, test } from "@playwright/test";
import { DASHBOARD, EDITOR, signIn, WEBSITE } from "./helpers";

// The sentence bank (ADR 0048). The e2e worker drafts with the fixed fake (TRANSLATION_PROVIDER=fake), new numbered
// prompts each time ("Tom / buy / 7 apples / the market"), so no language model is called. C1 Travel is this test's
// own: the learner test uses A2 Work, which must stay without bank prompts.

test("an admin drafts and approves prompts, and learners get them one at a time", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, EDITOR);
  await page.goto(DASHBOARD);
  await page.getByRole("navigation", { name: "Dashboard" }).getByRole("link", { name: "Sentence Bank" }).click();
  await expect(page.getByRole("heading", { name: "Sentence Bank", level: 1 })).toBeVisible();

  const write = page.getByRole("region", { name: "Write new prompts" });
  await write.getByLabel("Level").selectOption("C1");
  await write.getByLabel("Topic").selectOption("TRAVEL");
  await write.getByLabel("How many (1–20)").fill("2");
  await write.getByRole("button", { name: "Write prompts" }).click();
  await expect(page.getByText("new prompts are ready to check.", { exact: false })).toBeVisible({ timeout: 60_000 });

  // The two newest drafts: approve one, reject the other.
  const list = page.getByRole("region", { name: "Prompts", exact: true });
  await list.getByLabel("Level").selectOption("C1");
  await list.getByLabel("Topic").selectOption("TRAVEL");
  const rows = list.getByTestId("sentence-bank-row");
  await expect(rows.first()).toBeVisible();
  const keptPrompt = (await rows.nth(0).locator("p").first().textContent()) ?? "";
  const rejectedPrompt = (await rows.nth(1).locator("p").first().textContent()) ?? "";
  // Edit the answer of the one to keep, then approve it.
  await rows.nth(0).getByRole("button", { name: "Edit" }).click();
  const answer = rows.nth(0).getByLabel("Model answer");
  const edited = `${(await answer.inputValue()).replace(/\.$/, "")} today.`;
  await answer.fill(edited);
  await rows.nth(0).getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await rows.filter({ hasText: keptPrompt }).getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("1 prompt approved", { exact: false })).toBeVisible();
  page.once("dialog", (d) => void d.accept());
  await rows.filter({ hasText: rejectedPrompt }).getByRole("button", { name: "Reject" }).click();
  await expect(page.getByText("1 rejected.")).toBeVisible();
  await expect(rows.filter({ hasText: rejectedPrompt })).toHaveCount(0);

  await list.getByRole("tab", { name: "Approved" }).click();
  await expect(list.getByText(keptPrompt, { exact: true })).toBeVisible();
  await expect(list.getByText(edited)).toBeVisible();

  // Learners now get approved C1 Travel prompts from the bank, one at a time.
  await page.goto(`${WEBSITE}/writing?mode=build`);
  const panel = page.getByRole("tabpanel", { name: /Build a sentence/ });
  await panel.getByRole("radiogroup", { name: "Level" }).getByRole("radio", { name: "C1" }).click();
  await panel.getByRole("radio", { name: "Travel" }).click();
  await panel.getByRole("button", { name: "Start" }).click();
  const card = panel.getByRole("region", { name: "Prompt 1" });
  await expect(card.getByTestId("sentence-prompt")).toHaveText(/ \/ /);
  await expect(card.getByText("Written just now by our AI", { exact: false })).toHaveCount(0); // from the bank
  await expect(card.getByTestId("sentence-prompt")).not.toHaveText(rejectedPrompt);
});
