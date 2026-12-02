import { expect, test } from "@playwright/test";
import { DASHBOARD, EDITOR, inviteFreshEditor, signIn } from "./helpers";

// The Architecture Control Center (ADR 0025): an Owner syncs it with the code and reads its diagrams, details and live
// checks; other roles can't tell it exists until an Owner lets them in. Nothing secret reaches the page.
test("an owner syncs the Architecture Control Center, and only allowed roles can open it", async ({
  page,
  browser,
}) => {
  test.setTimeout(150_000);
  await signIn(page, EDITOR);
  await page.getByRole("navigation", { name: "Dashboard" }).getByRole("link", { name: "Architecture" }).click();
  await expect(page.getByRole("heading", { name: "Architecture Control Center", level: 1 })).toBeVisible();

  // SYNC UP scans the project and redraws; the notes match the code.
  await page.getByRole("button", { name: /SYNC UP/ }).click();
  await expect(page.getByText(/^Synced: \d+ added, \d+ removed, 0 note\(s\) to update\.$/)).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByText("What changed in the last sync")).toBeVisible();

  // The overview draws the Docker services; a click on one opens its details, with its files in the code.
  const diagram = page.locator(".react-flow");
  await expect(diagram.locator(".react-flow__node", { hasText: /^container\s*postgres/ })).toBeVisible();
  const sections = page.getByRole("navigation", { name: "Architecture sections" });
  await sections.getByRole("button", { name: "Docker Infrastructure" }).click();
  await diagram.locator(".react-flow__node", { hasText: /^container\s*api/ }).click();
  const details = page.getByRole("complementary", { name: "Details" });
  await expect(details.getByText("Docker service")).toBeVisible();
  await expect(details.getByText("apps/api/src/app.ts")).toBeVisible();
  await expect(details.getByText("🔵 Scanned")).toBeVisible();

  // Boxes can be dragged; Tidy up puts them back.
  const apiBox = diagram.locator(".react-flow__node", { hasText: /^container\s*api/ });
  const before = await apiBox.boundingBox();
  if (!before) throw new Error("no api box");
  // Its place in the diagram (not on screen, where zoom changes it).
  const placeOf = async () => (await apiBox.getAttribute("style"))?.match(/transform: [^;]+/)?.[0];
  const placed = await placeOf();
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2 + 60, before.y + before.height / 2 + 40, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await apiBox.boundingBox())?.x ?? 0).toBeGreaterThan(before.x + 20);
  await page.getByRole("button", { name: "↺ Tidy up" }).click();
  await expect.poll(placeOf).toBe(placed);

  // Tables come from the code; links come from PostgreSQL.
  await sections.getByRole("button", { name: "Database Architecture" }).click();
  await expect(diagram.locator(".react-flow__node", { hasText: "architecture_state" })).toBeVisible();

  // A data flow, step by step.
  await sections.getByRole("button", { name: "Data Flow" }).click();
  await page.getByRole("radio", { name: /Voice-over/ }).click();
  await expect(page.getByText("text to speech with timings", { exact: false }).first()).toBeVisible();

  // Live checks: the API answers.
  await sections.getByRole("button", { name: "Service Monitoring" }).click();
  const api = page.getByRole("listitem").filter({ has: page.getByText("API", { exact: true }) });
  await expect(api.getByText("up", { exact: true })).toBeVisible({ timeout: 20_000 });

  // Names, ports and counts only: no connection addresses or secret values.
  const html = await page.content();
  expect(html).not.toMatch(/postgres:\/\/|@postgres:5432|change-me/);

  // Another role: no link, and the page and its live checks are "not found".
  const other = await browser.newContext();
  const editorPage = await other.newPage();
  const editor = inviteFreshEditor("EDITOR");
  await signIn(editorPage, editor);
  await expect(editorPage.getByRole("link", { name: "Architecture" })).toHaveCount(0);
  expect((await editorPage.goto(`${DASHBOARD}/architecture`))?.status()).toBe(404);
  expect((await editorPage.request.get(`${DASHBOARD}/architecture/monitor`)).status()).toBe(404);

  // The Owner lets editors in; then takes it back.
  await page.getByText("🔒 Who can open this page").click();
  const editors = page.getByRole("checkbox", { name: "Editor" });
  await editors.check();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  expect((await editorPage.goto(`${DASHBOARD}/architecture`))?.status()).toBe(200);
  await expect(editorPage.getByText("read only")).toBeVisible();
  await editors.uncheck();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await expect.poll(async () => (await editorPage.goto(`${DASHBOARD}/architecture`))?.status()).toBe(404);
  await other.close();
});
