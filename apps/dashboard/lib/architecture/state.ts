import "server-only";
import { schema } from "@english/database";
import { eq, sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "../db";
import { getViewer, type Role, type Viewer } from "../viewer";
import { compare, readNotes, scan, sourceDir } from "./scan";
import type { Changes, DockerStats, Scan, Snapshot } from "./types";

/** The Control Center's one row. */
const ROW = "main";
export const ROLES: Role[] = ["OWNER", "ADMIN", "EDITOR", "REVIEWER", "VIEWER"];

export type ArchitectureState = {
  snapshot: Snapshot | null;
  changes: Changes | null;
  syncedAt: string | null;
  stats: DockerStats | null;
  statsAt: string | null;
  accessRoles: Role[];
  syncing: boolean;
  sourceAvailable: boolean;
};

async function row() {
  await db().insert(schema.architectureState).values({ id: ROW }).onConflictDoNothing();
  const [r] = await db().select().from(schema.architectureState).where(eq(schema.architectureState.id, ROW));
  if (!r) throw new Error("architecture_state is missing its row");
  return r;
}

export async function loadState(): Promise<ArchitectureState> {
  const r = await row();
  return {
    snapshot: (r.snapshot as Snapshot | null) ?? null,
    changes: (r.changes as Changes | null) ?? null,
    syncedAt: r.syncedAt?.toISOString() ?? null,
    stats: (r.stats as DockerStats | null) ?? null,
    statsAt: r.statsAt?.toISOString() ?? null,
    accessRoles: r.accessRoles as Role[],
    syncing: Boolean(r.syncStartedAt && Date.now() - r.syncStartedAt.getTime() < 5 * 60_000),
    sourceAvailable: sourceDir() !== null,
  };
}

const allowedFor = (viewer: Viewer, roles: Role[]) => viewer.memberships.some((m) => roles.includes(m.role));
const isOwner = (viewer: Viewer) => viewer.memberships.some((m) => m.role === "OWNER");

/** Whether the signed-in editor may open the Control Center (for the sidebar link). */
export async function canOpen(): Promise<boolean> {
  const viewer = await getViewer();
  try {
    return allowedFor(viewer, (await row()).accessRoles as Role[]);
  } catch {
    return false;
  }
}

/** Everyone else gets "not found": they can't tell the page exists. */
export async function requireAccess() {
  const viewer = await getViewer();
  const r = await row();
  if (!allowedFor(viewer, r.accessRoles as Role[])) notFound();
  return { viewer, owner: isOwner(viewer) };
}

/** Database links read from PostgreSQL itself: authoritative, and they catch links declared over several lines. */
async function liveReferences(): Promise<Map<string, { column: string; table: string }[]>> {
  const rows = (await db().execute(sql`
    select c.conrelid::regclass::text as "table", a.attname as "column", c.confrelid::regclass::text as "ref"
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.connamespace = 'public'::regnamespace
  `)) as unknown as { table: string; column: string; ref: string }[];
  const out = new Map<string, { column: string; table: string }[]>();
  for (const r of rows) {
    const list = out.get(r.table) ?? [];
    if (!list.some((x) => x.column === r.column)) list.push({ column: r.column, table: r.ref });
    out.set(r.table, list);
  }
  return out;
}

export type SyncResult = { ok: true; changes: Changes } | { ok: false; message: string };

/** SYNC UP: scan the project, merge the notes, compare with the snapshot before, keep only the latest. */
export async function syncUp(): Promise<SyncResult> {
  const { viewer } = await requireAccess();
  const root = sourceDir();
  if (!root)
    return {
      ok: false,
      message: "Source not available here: the project folder isn't mounted, so the last snapshot stays.",
    };
  const before = await row();
  const [locked] = await db()
    .update(schema.architectureState)
    .set({ syncStartedAt: new Date() })
    .where(
      sql`${schema.architectureState.id} = ${ROW} and (${schema.architectureState.syncStartedAt} is null or ${schema.architectureState.syncStartedAt} < now() - interval '5 minutes')`
    )
    .returning({ id: schema.architectureState.id });
  if (!locked) return { ok: false, message: "A sync is already running. Try again in a moment." };
  try {
    const [scanned, notes, refs] = await Promise.all([scan(root), readNotes(root), liveReferences()]);
    for (const t of scanned.tables) {
      const live = refs.get(t.name);
      if (live?.length) t.references = live;
    }
    const snapshot: Snapshot = { scan: scanned, notes };
    const previous = (before.snapshot as Snapshot | null)?.scan ?? null;
    const changes = compare(previous as Scan | null, snapshot, root);
    await db()
      .update(schema.architectureState)
      .set({ snapshot, changes, syncedAt: new Date(), syncedBy: viewer.id, syncStartedAt: null })
      .where(eq(schema.architectureState.id, ROW));
    return { ok: true, changes };
  } catch (error) {
    await db()
      .update(schema.architectureState)
      .set({ syncStartedAt: null })
      .where(eq(schema.architectureState.id, ROW));
    console.error(
      JSON.stringify({ level: "error", service: "dashboard", msg: "architecture sync failed", error: String(error) })
    );
    return { ok: false, message: "The sync failed. The last snapshot stays; see the dashboard's logs." };
  }
}

/** Who may open the page. Only an Owner can change it, and Owners always keep access. */
export async function setAccess(roles: Role[]): Promise<{ ok: boolean; message?: string }> {
  const { owner } = await requireAccess();
  if (!owner) return { ok: false, message: "Only an Owner can change who sees this page." };
  const clean = ROLES.filter((r) => r === "OWNER" || roles.includes(r));
  await db().update(schema.architectureState).set({ accessRoles: clean }).where(eq(schema.architectureState.id, ROW));
  return { ok: true };
}
