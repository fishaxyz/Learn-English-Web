import { defineConfig } from "@playwright/test";

// The tests run against `pnpm e2e:stack`, whose apps use the tests' own database (english_e2e), never the CMS's:
// commands they run (`pnpm docker:invite`) go there too.
process.env["APP_DB"] ??= "english_e2e";

// End-to-end tests against the test stack (`pnpm e2e:stack`: its own database, seeded, with an invited owner).
// Uses the installed Google Chrome, so no browser download is needed.
export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  fullyParallel: false,
  // One at a time: the tests share one account and the dev mailbox, and a sign-in link works once.
  workers: 1,
  reporter: [["list"]],
  use: { channel: "chrome", trace: "retain-on-failure" },
});
