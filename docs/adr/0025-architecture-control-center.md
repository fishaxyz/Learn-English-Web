# ADR 0025: Architecture Control Center

- Status: accepted
- Date: 2026-12-02

## Context

The owner wants one place to see, check and maintain the whole system as it grows: its parts, how they talk, where
data lives, what's healthy now, the known debt and the roadmap. It must show the real code and infrastructure, keep
live data, scanned facts, written notes and plans clearly apart, and never show secrets. An earlier static
Architecture Explorer (branch docs/architecture-explorer) had no protection and no live data.

## Decision

- **Where**: a section of the CMS, `/architecture` (dashboard). The owner chose this over a static page or a
  separate app, so it reuses the CMS sign-in and theme. Only the roles an Owner ticks may open it (default: Owner
  only; Owners always can); everyone else gets "not found", and the sidebar link is hidden. The server checks the
  role on the page, on SYNC UP, on the access setting and on the live-check route.
- **SYNC UP**: a button that scans the project and redraws. The dashboard container gets a read-only mount of
  approved folders only (`apps`, `packages`, `services`, `infrastructure`, `docs`, `e2e`, `package.json`; never
  `.env`, `.backups`, `.dev-mailbox`), and the scanner also skips anything that looks like a secret. It reads Docker
  Compose services, ports, volumes and dependencies (environment variable names only, never values), workspaces and
  dependencies, website and CMS routes and components, API modules, GraphQL operations, worker job types, schema
  tables and columns (links to other tables from PostgreSQL itself), migrations, ADRs and browser storage keys. Only
  the latest snapshot is kept (`architecture_state`), with what changed since the previous one. One sync at a time.
  Where the source isn't mounted (a hosted server), the last snapshot stays.
- **Written notes**: what a scan can't know (descriptions, connections, data flows, AI, storage, technical debt,
  roadmap) lives in `docs/architecture/control-center.yaml`. Every sync checks it: notes pointing at missing files,
  or code with no note, are listed under "What changed".
- **Labels**: 🟢 Live (measured now), 🔵 Scanned (read from the code), ✍️ Written (the notes), 🟣 Proposed (a plan),
  📸 Snapshot (Docker figures with their time).
- **Live monitoring**: health of the API, website, PostgreSQL and the local AI; the worker judged by the job queue
  (it has no address); database and table sizes; the queue; media storage; ElevenLabs credits. Refreshed every 30 s.
  Job errors show their first line only, with anything like a key hidden.
- **CPU, memory, disk per container**: `pnpm arch:stats` on the host records Docker's own figures. The CMS is never
  given access to Docker, which would let a break-in control every container.
- **Diagrams**: React Flow 12 (MIT) draws them, ELK (elkjs, EPL-2.0, used unmodified) places the boxes, groups inside
  groups, orthogonal arrows and room for labels. Groups fold into one box; a click shows details with the files in
  the code; zoom, fit, minimap and full screen. Box colour shows what a part does; numbered badges show a flow's steps.
  Every view reads top to bottom (easier to follow than left to right). Boxes and groups can be dragged: a group
  carries its boxes, a box dragged outward makes its group grow, arrows move with their ends (or are redrawn as a
  stepped line when the ends move apart), and "Tidy up" puts everything back where ELK placed it. "Undo" (or ⌘Z / Ctrl+Z) takes back the last move, fold or
  tidy-up, up to 50 steps; the history lasts while the view is open.

## Consequences

- Adding a service, table, page, module or job shows up on the next SYNC UP; describing it means editing the notes.
- The dashboard has three new dependencies (`@xyflow/react`, `elkjs`, `yaml`) and its own table.
- Links to `sites` and `users` (on nearly every table) are left out of the database drawing and listed per table.
