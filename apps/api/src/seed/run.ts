// `pnpm --filter @english/api seed [--samples]`: sets up the local site (topics, exam labels). `--samples` adds sample
// words and lessons, for the end-to-end tests' own database only (infrastructure/e2e-db.sh). Never run it against production.
import { databaseUrl, parseEnv } from "@english/config/env";
import { createDatabase } from "@english/database";
import { parseArgs } from "node:util";
import { z } from "zod";
import { seed } from "./seed";

const env = parseEnv(
  z.object({
    DATABASE_URL: databaseUrl,
    NODE_ENV: z.string().default("development"),
    SEED_SITE_DOMAIN: z.string().trim().toLowerCase().default("localhost"),
  }),
  process.env
);
if (env.NODE_ENV === "production") {
  console.error("Refusing to seed sample content with NODE_ENV=production.");
  process.exit(1);
}

const { values } = parseArgs({ options: { samples: { type: "boolean", default: false } } });

const database = createDatabase(env.DATABASE_URL, { max: 2, applicationName: "seed" });
try {
  const result = await seed(database.db, env.SEED_SITE_DOMAIN, undefined, { samples: values.samples });
  console.log(
    JSON.stringify({
      level: "info",
      service: "seed",
      msg: result.created
        ? values.samples
          ? "site and sample content created"
          : "site created"
        : "linked" in result && result.linked
          ? `site exists; updated ${result.linked} sample item(s)`
          : "site already exists; nothing changed",
      domain: env.SEED_SITE_DOMAIN,
    })
  );
} finally {
  await database.close();
}
