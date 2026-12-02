import { jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { siteRole } from "./common";
import { users } from "./identity";

/**
 * The Architecture Control Center's state (dashboard /architecture): one row ("main"). Only the latest SYNC UP
 * snapshot is kept, with what changed since the one before; Docker figures come from `pnpm arch:stats` on the
 * host. Never put secrets here: the snapshot holds names, paths, ports and counts only.
 */
export const architectureState = pgTable("architecture_state", {
  id: text().primaryKey(),
  /** The scanned code plus the written notes (docs/architecture/control-center.yaml), as the page draws them. */
  snapshot: jsonb(),
  /** What the latest sync found added, removed or missing, compared with the snapshot before it. */
  changes: jsonb(),
  syncedAt: timestamp({ withTimezone: true }),
  syncedBy: uuid().references(() => users.id, { onDelete: "set null" }),
  /** Set while a sync runs, so two can't run at once. */
  syncStartedAt: timestamp({ withTimezone: true }),
  /** Per-container CPU, memory and disk from `pnpm arch:stats`, with when they were taken. */
  stats: jsonb(),
  statsAt: timestamp({ withTimezone: true }),
  /** Which site roles may open the page; only an Owner can change it. */
  accessRoles: siteRole().array().notNull().default(["OWNER"]),
});
