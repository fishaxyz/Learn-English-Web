import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";

export const DASHBOARD = process.env.DASHBOARD_URL ?? "http://localhost:3401";
export const WEBSITE = process.env.WEBSITE_URL ?? "http://localhost:3400";
export const MAILBOX = process.env.MAILBOX ?? ".dev-mailbox/sign-in-links.jsonl";
export const EDITOR = process.env.E2E_EDITOR ?? "owner@example.test"; // invited as OWNER: writes and reviews

/** The newest sign-in link sent to `to` after `since` (the dev mailbox stands in for email). */
async function signInLink(to: string, since: number): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const lines = readFileSync(MAILBOX, "utf8").trim().split("\n").reverse();
    for (const line of lines) {
      const mail = JSON.parse(line) as { to: string; url: string; at: string };
      if (mail.to === to && Date.parse(mail.at) >= since) return mail.url;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("No sign-in link arrived");
}

/** Signs in to the dashboard with an emailed link (the dev mailbox stands in for email). */
export async function signIn(page: Page, email: string) {
  const asked = Date.now() - 1000;
  await page.goto(`${DASHBOARD}/sign-in`);
  await page.getByText("No password yet, or forgot it?").click();
  await page.getByLabel("Email for a sign-in link").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.goto(await signInLink(email, asked));
  await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
}

/** Invites a fresh editor through the real invite command, so each run starts from a clean account. */
export function inviteFreshEditor(role = "EDITOR"): string {
  const email = `e2e-${Date.now().toString(36)}@example.test`;
  execFileSync("pnpm", ["-s", "docker:invite", "--email", email, "--site", "localhost", "--role", role], {
    stdio: "ignore",
  });
  return email;
}

/** Selects `word` in the lesson text the way a mouse would, and links it to its first meaning in the word bank. */
export async function linkWord(page: Page, word: string) {
  const text = page.getByLabel("Lesson text");
  await text.click(); // the editor follows the selection only while it has focus
  await text.evaluate((el, w) => {
    for (const p of el.querySelectorAll("p")) {
      const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const start = (node.textContent ?? "").indexOf(w);
        if (start < 0) continue;
        const range = document.createRange();
        range.setStart(node, start);
        range.setEnd(node, start + w.length);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        return;
      }
    }
    throw new Error(`"${w}" isn't in the text`);
  }, word);
  await page.getByRole("button", { name: "Link word to its meaning" }).click();
  await page
    .getByRole("region", { name: "Link a word to its meaning" })
    .getByRole("button", { name: new RegExp(word) })
    .first()
    .click();
  // Linked in the text (the Vocabulary step lists the linked words too).
  await expect(text.locator(".lexical-link", { hasText: word })).toBeVisible();
}

/** Opens a step of the lesson page (Script, Vocabulary, Question bank, Publish: ADR 0030; the voice-over is in Publish). */
export async function goToStep(page: Page, title: string) {
  await page
    .getByRole("navigation", { name: "Lesson steps" })
    .getByRole("button", { name: new RegExp(`^${title} `) })
    .click();
  await expect(page.getByRole("heading", { level: 2, name: `Step ${stepNumber(title)} · ${title}` })).toBeVisible();
}
const stepNumber = (title: string) => ["Script", "Vocabulary", "Question bank", "Publish"].indexOf(title) + 1;

/** Adds one True/False/Not given question and saves the exercises (in the Question bank step). */
export async function addQuestion(page: Page, statement: string, answer: "TRUE" | "FALSE" | "NOT_GIVEN") {
  await goToStep(page, "Question bank");
  await page.getByRole("button", { name: "Add an exercise set" }).click();
  await page.getByRole("button", { name: "True / False / Not given" }).click();
  await page.getByLabel("Statement").fill(statement);
  await page.getByLabel("Answer").selectOption(answer);
  await page.getByRole("button", { name: "Save exercises" }).click();
  await expect(page.getByRole("button", { name: "Exercises saved" })).toBeVisible();
}

/**
 * Makes a voice-over with the first test voice and approves it. The end-to-end stack runs with TTS_PROVIDER=fake,
 * so the voice is silent and nothing is spent.
 */
export async function makeTestVoiceover(page: Page) {
  await goToStep(page, "Publish"); // the voice-over is made last, in the Publish step
  await waitForTranslationAndGrammar(page); // a reading's voice-over waits for them (ADR 0033)
  const voice = page.locator("#voice");
  await voice.locator('input[type="checkbox"][id^="voice-"]').first().check();
  page.once("dialog", (d) => void d.accept());
  await voice.getByRole("button", { name: "Make voice-over" }).click();
  await approveWhenReady(page);
}

/** Waits for the worker to finish the voice-over (it polls every few seconds), then approves it. */
export async function approveWhenReady(page: Page) {
  const voice = page.locator("#voice");
  await expect(voice.getByText("Ready to check")).toBeVisible({ timeout: 60_000 });
  await voice.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(voice.getByText("Approved", { exact: true })).toBeVisible();
}

/**
 * "Save and continue" on the New reading page (step 1): it saves the draft and opens the lesson at its Vocabulary
 * step; then back to the Script step to keep editing.
 */
export async function saveAndEdit(page: Page, title: string) {
  await page.getByRole("button", { name: "Save and continue: Vocabulary →" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Step 2 · Vocabulary" })).toBeVisible();
  await goToStep(page, "Script");
}

/**
 * Waits until a reading's automatic translation and grammar are made (ADR 0032–0034): in the Publish step its status
 * line, in the Script step the panel's. Publishing and the voice-over wait for them. The test stack's stand-ins are
 * quick (and its pause between steps is 0).
 */
export async function waitForTranslationAndGrammar(page: Page) {
  const publish = page.locator("#translation-grammar-publish");
  const status = (await publish.isVisible())
    ? page.locator("#publish-preparation-status")
    : (await page.locator("#translation-grammar").isVisible())
      ? page.locator("#preparation-status")
      : null;
  if (!status) return; // not a reading: nothing made automatically
  await expect(status).toHaveText(/All done|couldn't|wasn't running|Not made yet/, { timeout: 90_000 });
}

/**
 * "Apply" in the Script step's Translation section (ADR 0035): saves the script if needed, starts the translations
 * and grammar, and waits until they're made.
 */
export async function applyTranslation(page: Page) {
  await page.locator("#translation-choice").getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page.locator("#translation-choice").getByRole("button", { name: "Apply", exact: true })).toBeEnabled();
  await expect(page.locator("#preparation-status")).toHaveText(/All done|couldn't|wasn't running/, {
    timeout: 90_000,
  });
}

/** Publishes from the Publish step with Publish now (accepting the confirmation). */
export async function publishNow(page: Page) {
  await goToStep(page, "Publish");
  await waitForTranslationAndGrammar(page);
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Publish now" }).click();
  await expect(page.getByText(/Published as revision \d+\./)).toBeVisible();
}

/** Clicks the middle of `word` inside the article's text `context` (a word in running text has no element). */
export async function clickText(page: Page, context: string, word: string) {
  const box = await textBox(page, context, word);
  await page.mouse.click(box.x, box.y);
}

/** Moves the mouse onto `word` inside the text `context` (the first place it's found in the article). */
export async function hoverText(page: Page, context: string, word: string) {
  const box = await textBox(page, context, word);
  await page.mouse.move(box.x, box.y);
}

/** The middle of `word` inside the article's text `context`, scrolled into view first. */
export async function textBox(page: Page, context: string, word: string) {
  const measure = (scroll: boolean) =>
    page.evaluate(
      ({ context, word, scroll }) => {
        const root = document.querySelector("#panel-article");
        const walker = document.createTreeWalker(root ?? document.body, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const at = node.textContent?.indexOf(context) ?? -1;
          if (at < 0) continue;
          const range = document.createRange();
          const start = at + context.indexOf(word);
          range.setStart(node, start);
          range.setEnd(node, start + word.length);
          if (scroll) node.parentElement?.scrollIntoView({ block: "center" });
          const r = range.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        }
        return null;
      },
      { context, word, scroll }
    );
  // Scroll first and let it settle: a computer's card closes when the page scrolls.
  if (!(await measure(true))) throw new Error(`"${context}" isn't in the article`);
  await page.waitForTimeout(300);
  const box = await measure(false);
  if (!box) throw new Error(`"${context}" isn't in the article`);
  return box;
}

/** Opens Reading settings (the ⚙️ button's floating panel on the reading page) and returns the panel. */
export async function openReadingSettings(page: Page) {
  const panel = page.getByRole("dialog", { name: "Reading settings" });
  if (!(await panel.isVisible())) await page.getByRole("button", { name: "Reading settings", exact: true }).click();
  await expect(panel).toBeVisible();
  return panel;
}

/** Closes Reading settings with Esc, so the lesson text can be clicked again. */
export async function closeReadingSettings(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Reading settings" })).toBeHidden();
}
