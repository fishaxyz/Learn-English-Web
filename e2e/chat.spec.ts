import { expect, test } from "@playwright/test";
import { WEBSITE } from "./helpers";

// Chatting (ADR 0046). The e2e stack runs the writing service with fixed fake answers (WRITING_PROVIDER=fake):
// the fake corrector fixes "go" after "yesterday" and "a" before a vowel; the fake friend's replies are fixed.

test("a learner chats with the AI friend, and a message with mistakes gets them marked", async ({ page }) => {
  await page.goto(WEBSITE);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Chat" }).click();
  await expect(page.getByRole("heading", { name: "Chat with an AI friend", level: 1 })).toBeVisible();

  // Pick a level and a topic; Sam opens the chat.
  await page.getByRole("radio", { name: "A2 Elementary" }).check({ force: true });
  await page.getByRole("radio", { name: "Travel" }).check({ force: true });
  await page.getByRole("button", { name: "Start chatting" }).click();
  const log = page.getByRole("log", { name: "Messages" });
  await expect(log).toContainText("Hi! I'm Sam. Let's chat about travel.");
  await expect(page.getByText("Your AI friend · A2 · Travel")).toBeVisible();

  // A correct message: Sam answers, and there's no correction.
  const box = page.getByRole("textbox", { name: "Your message" });
  await box.fill("I like trains.");
  await box.press("Enter");
  await expect(log).toContainText("That's interesting! Tell me more. (2 messages, A2)");
  await expect(log.getByLabel("Correction")).toHaveCount(0);

  // A message with mistakes: each error in red, its fix in green; casual style ("i", no full stop) is left alone.
  await box.fill("i go to the station yesterday with a old friend");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(log).toContainText("(4 messages, A2)"); // the chat goes on
  const correction = log.getByLabel("Correction");
  await expect(correction).toHaveCount(1);
  await expect(correction.locator("del")).toHaveText(["wrong: go", "wrong: a"]);
  await expect(correction.locator("ins")).toHaveText(["fix: went", "fix: an"]);
  await correction.getByText("Why?").click();
  await expect(correction).toContainText("Use the past tense for finished actions.");

  // The chat is kept in this browser: it's still there after a reload, until a new chat.
  await page.reload();
  await expect(page.getByRole("log", { name: "Messages" }).getByLabel("Correction")).toHaveCount(1);
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "New chat" }).click();
  await expect(page.getByRole("button", { name: "Start chatting" })).toBeVisible();
});

test("too long a message can't be sent", async ({ page }) => {
  await page.goto(`${WEBSITE}/chat`);
  await page.getByRole("button", { name: "Start chatting" }).click();
  await page.getByRole("textbox", { name: "Your message" }).fill(Array(61).fill("word").join(" "));
  await expect(page.getByText("Too long: 61 words.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send" })).toBeDisabled();
});
