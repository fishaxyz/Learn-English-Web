"use client";

import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { fmtBytes, graphFor, SECTIONS, type Details, type SectionId, type Source } from "../../lib/architecture/graphs";
import type { Changes, DockerStats, Monitor, Snapshot } from "../../lib/architecture/types";

// React Flow and ELK only run in the browser.
const Diagram = dynamic(() => import("./diagram").then((m) => m.Diagram), {
  ssr: false,
  loading: () => <p className="p-6 text-sm text-muted">Loading the diagram…</p>,
});

type Role = "OWNER" | "ADMIN" | "EDITOR" | "REVIEWER" | "VIEWER";

export type CenterProps = {
  snapshot: Snapshot | null;
  changes: Changes | null;
  syncedAt: string | null;
  stats: DockerStats | null;
  statsAt: string | null;
  accessRoles: Role[];
  syncing: boolean;
  sourceAvailable: boolean;
  owner: boolean;
  sync: () => Promise<{ ok: true; changes: Changes } | { ok: false; message: string }>;
  saveAccess: (roles: Role[]) => Promise<{ ok: boolean; message?: string }>;
};

/** The four kinds of fact, always labelled. */
export const SOURCE: Record<Source, { label: string; chip: string; note: string }> = {
  live: { label: "🟢 Live", chip: "bg-good-soft text-good", note: "measured just now" },
  scanned: { label: "🔵 Scanned", chip: "bg-pastel-sky text-pastel-sky-ink", note: "read from the code by SYNC UP" },
  written: { label: "✍️ Written", chip: "bg-pastel-butter text-pastel-butter-ink", note: "described in the notes" },
  proposed: { label: "🟣 Proposed", chip: "bg-pastel-lilac text-pastel-lilac-ink", note: "a plan, not built" },
};

const INTRO: Record<SectionId, string> = {
  overview: "Every running part and outside service, inside its boundary, with how they talk. Dots show live health.",
  structure: "The monorepo's folders and workspaces; arrows show which workspace uses which.",
  docker: "The compose services, their volumes and start order (dashed: “starts after”), and the way out to this Mac.",
  frontend:
    "The website's and the CMS's pages and API routes, their components (fold ＋ to open) and how they reach the API.",
  backend:
    "The API's modules, its GraphQL schema files (fold ＋ to open) and the worker's job types each module queues.",
  database:
    "Every table, grouped by schema file, with its links to other tables. Links to sites and users (on almost every table) are left out of the drawing: open a table to see all of them. Sizes are live.",
  connections: "Who calls whom, numbered, with the protocol on each arrow. Red: leaves this computer.",
  dataflow: "One feature from start to end, step by step. Dashed: partly built or planned.",
  ai: "Where each AI and language tool runs, and which jobs use it.",
  storage: "Where text, audio, files and browser settings are kept, and who reads or writes them.",
  monitoring: "Live health, database, queue and storage, plus Docker's own figures from the last `pnpm arch:stats`.",
  debt: "Known issues, bottlenecks and what to do about them.",
  roadmap: "What's built, switched off, planned or only proposed, and the decision records (ADRs).",
};

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "never";

/** A time in the reader's own format: the server's may differ, so the browser's wins without a warning. */
function When({ iso }: { iso: string | null }) {
  return (
    <time dateTime={iso ?? undefined} suppressHydrationWarning>
      {when(iso)}
    </time>
  );
}

function Chips({ sources }: { sources: Source[] }) {
  return (
    <span className="flex flex-wrap gap-1">
      {sources.map((s) => (
        <span
          key={s}
          title={SOURCE[s].note}
          className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${SOURCE[s].chip}`}
        >
          {SOURCE[s].label}
        </span>
      ))}
    </span>
  );
}

function DetailsPanel({ details, onClose }: { details: Details; onClose: () => void }) {
  return (
    <aside
      aria-label="Details"
      className="flex max-h-[calc(100dvh-7rem)] w-full flex-col gap-3 overflow-y-auto rounded-3xl border border-line/70 bg-surface p-5 shadow-soft xl:w-96"
    >
      <div className="flex items-start gap-2">
        <div className="flex-1">
          <p className="text-xs font-bold tracking-wider text-muted uppercase">{details.kind}</p>
          <h3 className="text-lg font-extrabold break-words">{details.title}</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close details"
          className="rounded-full px-2 text-lg text-muted hover:text-ink"
        >
          ×
        </button>
      </div>
      <Chips sources={details.sources} />
      {details.description ? <p className="text-sm leading-relaxed">{details.description}</p> : null}
      {details.facts.length ? (
        <dl className="flex flex-col gap-2 text-sm">
          {details.facts.map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs font-bold text-muted">{k}</dt>
              <dd className="break-words">{v}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {details.paths.length ? (
        <div>
          <p className="text-xs font-bold text-muted">In the code</p>
          <ul className="mt-1 flex flex-col gap-1">
            {details.paths.map((p) => (
              <li key={p} className="rounded-lg bg-paper px-2 py-1 font-mono text-xs break-all">
                {p}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </aside>
  );
}

function Legend() {
  const kinds = [
    ["bg-pastel-sky border-pastel-sky-ink/30", "Stores data"],
    ["bg-pastel-mint border-pastel-mint-ink/30", "Runs jobs"],
    ["bg-surface border-accent/50", "Serves an API"],
    ["bg-pastel-lilac border-pastel-lilac-ink/30", "Entry point / UI"],
    ["bg-pastel-butter border-dashed border-pastel-butter-ink/40", "Outside / this Mac"],
    ["bg-pastel-pink border-pastel-pink-ink/30", "Runs the platform"],
  ];
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted">
      <span className="font-bold tracking-wider uppercase">Box colour</span>
      {kinds.map(([c, n]) => (
        <span key={n} className="flex items-center gap-1.5">
          <span className={`size-3.5 rounded border ${c}`} />
          {n}
        </span>
      ))}
      <span className="flex items-center gap-1.5">
        <span className="size-2.5 rounded-full bg-good" /> up
        <span className="ml-1 size-2.5 rounded-full bg-bad" /> down
        <span className="ml-1 size-2.5 rounded-full bg-muted/60" /> unknown
      </span>
    </div>
  );
}

function ChangesPanel({ changes, syncedAt }: { changes: Changes; syncedAt: string | null }) {
  const total = changes.added.length + changes.removed.length + changes.warnings.length;
  return (
    <details className="group rounded-2xl border border-line/70 bg-surface px-4 py-3 text-sm shadow-soft">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 font-bold [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="text-muted transition-transform group-open:rotate-90">
          ▸
        </span>
        What changed in the last sync
        <span className="rounded-full bg-good-soft px-2 text-xs text-good">+{changes.added.length}</span>
        <span className="rounded-full bg-bad-soft px-2 text-xs text-bad">−{changes.removed.length}</span>
        <span className="rounded-full bg-pastel-butter px-2 text-xs text-pastel-butter-ink">
          ⚠ {changes.warnings.length}
        </span>
        <span className="font-normal text-muted">
          {changes.previousAt ? (
            <>
              compared with the sync of <When iso={changes.previousAt} />
            </>
          ) : (
            "first sync: nothing to compare"
          )}{" "}
          · synced <When iso={syncedAt} />
        </span>
      </summary>
      {total ? (
        <div className="mt-3 grid gap-4 md:grid-cols-3">
          {[
            ["Added", changes.added, "text-good"],
            ["Removed", changes.removed, "text-bad"],
            ["Notes to update", changes.warnings, "text-pastel-butter-ink"],
          ].map(([title, list, tone]) => (
            <div key={title as string}>
              <p className={`text-xs font-bold tracking-wider uppercase ${tone as string}`}>{title as string}</p>
              <ul className="mt-1 flex max-h-48 flex-col gap-1 overflow-y-auto">
                {(list as string[]).length ? (
                  (list as string[]).map((x) => (
                    <li key={x} className="rounded-lg bg-paper px-2 py-1 text-xs">
                      {x}
                    </li>
                  ))
                ) : (
                  <li className="text-xs text-muted">Nothing.</li>
                )}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-2 text-muted">Nothing changed, and the notes match the code.</p>
      )}
    </details>
  );
}

const STATUS_STYLE: Record<string, string> = {
  up: "bg-good-soft text-good",
  down: "bg-bad-soft text-bad",
  unknown: "bg-paper text-muted",
};

function MonitoringView({
  monitor,
  stats,
  statsAt,
  error,
}: {
  monitor: Monitor | null;
  stats: DockerStats | null;
  statsAt: string | null;
  error: string | null;
}) {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
        <Chips sources={["live"]} /> health, database, queue, storage and credits, checked every 30 seconds
        {monitor ? ` · last check ${new Date(monitor.checkedAt).toLocaleTimeString()}` : ""}
        {error ? <span className="text-bad">· {error}</span> : null}
      </div>
      {monitor ? (
        <>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {monitor.services.map((s) => (
              <li
                key={s.id}
                className="flex flex-col gap-1 rounded-2xl border border-line/70 bg-surface p-4 shadow-soft"
              >
                <div className="flex items-center gap-2">
                  <span className="font-bold">{s.name}</span>
                  <span
                    className={`ml-auto rounded-full px-2 py-0.5 text-xs font-bold uppercase ${STATUS_STYLE[s.status]}`}
                  >
                    {s.status}
                  </span>
                </div>
                <p className="text-sm text-muted">{s.detail}</p>
                {s.latencyMs !== null ? <p className="text-xs text-muted">{s.latencyMs} ms</p> : null}
              </li>
            ))}
          </ul>
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-2xl border border-line/70 bg-surface p-4 shadow-soft">
              <h3 className="font-extrabold">Database · {fmtBytes(monitor.database.sizeBytes)}</h3>
              <p className="text-xs text-muted">{monitor.database.connections} connections · largest tables</p>
              <table className="mt-2 w-full text-sm">
                <tbody>
                  {monitor.database.tables.map((t) => (
                    <tr key={t.name} className="border-t border-line/60">
                      <td className="py-1 font-mono text-xs">{t.name}</td>
                      <td className="py-1 text-right text-muted">≈{t.rows.toLocaleString()} rows</td>
                      <td className="py-1 text-right">{fmtBytes(t.bytes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <section className="flex flex-col gap-3 rounded-2xl border border-line/70 bg-surface p-4 shadow-soft">
              <h3 className="font-extrabold">Job queue</h3>
              <div className="flex flex-wrap gap-2">
                {monitor.jobs.map((j) => (
                  <span key={j.status} className="rounded-full bg-paper px-3 py-1 text-sm">
                    {j.status.toLowerCase()} <b>{j.count}</b>
                  </span>
                ))}
              </div>
              <table className="w-full text-sm">
                <tbody>
                  {monitor.recentJobs.map((j, i) => (
                    <tr key={i} className="border-t border-line/60 align-top">
                      <td className="py-1 font-mono text-xs">{j.type}</td>
                      <td className="py-1 text-xs">{j.status.toLowerCase()}</td>
                      <td className="py-1 text-right text-xs text-muted">{new Date(j.updatedAt).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <section className="rounded-2xl border border-line/70 bg-surface p-4 shadow-soft">
              <h3 className="font-extrabold">Media storage</h3>
              <ul className="mt-2 flex flex-col gap-1 text-sm">
                {monitor.media.map((m) => (
                  <li key={m.kind} className="flex justify-between border-t border-line/60 py-1">
                    <span>{m.kind}</span>
                    <span>
                      {m.files} files · {fmtBytes(m.bytes)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
            <section className="rounded-2xl border border-line/70 bg-surface p-4 shadow-soft">
              <h3 className="font-extrabold">ElevenLabs credits</h3>
              {monitor.credits?.limit ? (
                <>
                  <p className="mt-1 text-sm">
                    {(monitor.credits.used ?? 0).toLocaleString()} of {monitor.credits.limit.toLocaleString()}{" "}
                    characters this month
                  </p>
                  <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-paper">
                    <div
                      className={`h-full ${monitor.credits.paused ? "bg-bad" : monitor.credits.warning ? "bg-pastel-butter-ink" : "bg-good"}`}
                      style={{
                        width: `${Math.min(100, ((monitor.credits.used ?? 0) / monitor.credits.limit) * 100)}%`,
                      }}
                    />
                  </div>
                </>
              ) : (
                <p className="mt-1 text-sm text-muted">Not known (no key, or the test voices are in use).</p>
              )}
            </section>
          </div>
        </>
      ) : (
        <p className="text-sm text-muted">Checking…</p>
      )}
      <section className="rounded-2xl border border-line/70 bg-surface p-4 shadow-soft">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-extrabold">Containers: CPU, memory, disk</h3>
          <span className="rounded-full bg-paper px-2 py-0.5 text-[11px] font-bold text-muted">
            📸 Snapshot from <When iso={statsAt} />
          </span>
        </div>
        <p className="mt-1 text-xs text-muted">
          Recorded on this Mac by <code className="rounded bg-paper px-1">pnpm arch:stats</code>: the CMS is never given
          access to Docker itself.
        </p>
        {stats ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="text-left text-xs text-muted">
                <tr>
                  <th className="py-1">Container</th>
                  <th>State</th>
                  <th>CPU</th>
                  <th>Memory</th>
                  <th>Network in / out</th>
                  <th>Disk read / write</th>
                </tr>
              </thead>
              <tbody>
                {stats.containers.map((c) => (
                  <tr key={c.name} className="border-t border-line/60">
                    <td className="py-1 font-mono text-xs">{c.service || c.name}</td>
                    <td className="text-xs">{c.state}</td>
                    <td>{c.cpu}</td>
                    <td>
                      {c.memory} <span className="text-xs text-muted">({c.memoryPercent})</span>
                    </td>
                    <td className="text-xs">{c.net}</td>
                    <td className="text-xs">{c.block}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-3 grid gap-4 md:grid-cols-2">
              <div>
                <p className="text-xs font-bold text-muted">Images</p>
                <ul className="text-sm">
                  {stats.images.map((i) => (
                    <li key={`${i.repository}:${i.tag}`} className="flex justify-between border-t border-line/60 py-1">
                      <span className="font-mono text-xs">{i.repository}</span>
                      <span>{i.size}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="text-xs font-bold text-muted">Volumes</p>
                <ul className="text-sm">
                  {stats.volumes.map((v) => (
                    <li key={v.name} className="flex justify-between border-t border-line/60 py-1">
                      <span className="font-mono text-xs">{v.name}</span>
                      <span>{v.size}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted">No snapshot yet. Run pnpm arch:stats in the project folder.</p>
        )}
      </section>
    </div>
  );
}

const SEVERITY: Record<string, string> = {
  high: "bg-bad-soft text-bad",
  medium: "bg-pastel-butter text-pastel-butter-ink",
  low: "bg-paper text-muted",
};

function DebtView({ snapshot, onSelect }: { snapshot: Snapshot; onSelect: (d: Details) => void }) {
  const order = { high: 0, medium: 1, low: 2 };
  const list = [...snapshot.notes.debt].sort(
    (a, b) => Number(a.status === "fixed") - Number(b.status === "fixed") || order[a.severity] - order[b.severity]
  );
  return (
    <div className="flex flex-col gap-3">
      <Chips sources={["written"]} />
      <ul className="grid gap-3 lg:grid-cols-2">
        {list.map((d) => (
          <li key={d.id}>
            <button
              type="button"
              onClick={() =>
                onSelect({
                  title: `${d.id} · ${d.title}`,
                  kind: `${d.kind} · ${d.severity}${d.status === "fixed" ? " · fixed" : ""}`,
                  sources: ["written"],
                  description: d.detail,
                  facts: [["What to do", d.fix]],
                  paths: d.paths ?? [],
                })
              }
              className={`flex h-full w-full flex-col gap-1.5 rounded-2xl border border-line/70 bg-surface p-4 text-left shadow-soft hover:shadow-lift ${d.status === "fixed" ? "opacity-60" : ""}`}
            >
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs text-muted">{d.id}</span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold uppercase ${SEVERITY[d.severity]}`}>
                  {d.severity}
                </span>
                <span className="rounded-full bg-paper px-2 py-0.5 text-[11px]">{d.kind}</span>
                {d.status === "fixed" ? (
                  <span className="rounded-full bg-good-soft px-2 py-0.5 text-[11px] font-bold text-good">fixed</span>
                ) : null}
              </span>
              <span className="font-bold">{d.title}</span>
              <span className="text-sm text-muted">{d.detail}</span>
              <span className="text-sm">
                <b>Fix:</b> {d.fix}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

const ROADMAP_COLUMNS = [
  ["built", "Built", "bg-good-soft text-good"],
  ["partial", "Partly built", "bg-pastel-sky text-pastel-sky-ink"],
  ["off", "Built, switched off", "bg-paper text-muted"],
  ["planned", "Planned", "bg-pastel-butter text-pastel-butter-ink"],
  ["proposed", "🟣 Proposed", "bg-pastel-lilac text-pastel-lilac-ink"],
] as const;

function RoadmapView({ snapshot }: { snapshot: Snapshot }) {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap gap-2">
        <Chips sources={["written", "proposed"]} />
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
        {ROADMAP_COLUMNS.map(([status, title, tone]) => (
          <section
            key={status}
            className="flex flex-col gap-2 rounded-2xl border border-line/70 bg-surface p-3 shadow-soft"
          >
            <h3 className={`self-start rounded-full px-2.5 py-0.5 text-xs font-bold ${tone}`}>{title}</h3>
            <ul className="flex flex-col gap-1.5">
              {snapshot.notes.roadmap
                .filter((r) => r.status === status)
                .map((r) => (
                  <li
                    key={r.name}
                    className={`rounded-xl bg-paper px-2.5 py-1.5 text-sm ${status === "proposed" ? "border border-dashed border-pastel-lilac-ink/40" : ""}`}
                  >
                    <span className="font-semibold">{r.name}</span>
                    {r.adr ? <span className="ml-1 font-mono text-[11px] text-muted">ADR {r.adr}</span> : null}
                    {r.note ? <span className="block text-xs text-muted">{r.note}</span> : null}
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
      <section className="rounded-2xl border border-line/70 bg-surface p-4 shadow-soft">
        <div className="flex items-center gap-2">
          <h3 className="font-extrabold">Decision records</h3>
          <Chips sources={["scanned"]} />
        </div>
        <ul className="mt-2 grid gap-1 md:grid-cols-2">
          {snapshot.scan.adrs.map((a) => (
            <li key={a.file} className="flex gap-2 border-t border-line/60 py-1 text-sm">
              <span className="font-mono text-xs text-muted">{a.number}</span>
              <span className="flex-1">{a.title}</span>
              <span className="max-w-40 truncate text-xs text-muted" title={a.status}>
                {a.status}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function AccessSetting({ roles, save }: { roles: Role[]; save: CenterProps["saveAccess"] }) {
  const [chosen, setChosen] = useState<Role[]>(roles);
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const all: Role[] = ["OWNER", "ADMIN", "EDITOR", "REVIEWER", "VIEWER"];
  return (
    <details className="rounded-2xl border border-line/70 bg-surface px-4 py-3 text-sm shadow-soft">
      <summary className="cursor-pointer font-bold">🔒 Who can open this page</summary>
      <p className="mt-2 text-muted">
        Only an Owner can change this. Anyone else gets “not found”, so they can’t tell the page exists.
      </p>
      <div className="mt-2 flex flex-wrap gap-3">
        {all.map((r) => (
          <label key={r} className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={r === "OWNER" || chosen.includes(r)}
              disabled={r === "OWNER"}
              onChange={(e) => setChosen((now) => (e.target.checked ? [...now, r] : now.filter((x) => x !== r)))}
            />
            {r.charAt(0) + r.slice(1).toLowerCase()}
          </label>
        ))}
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            setMessage(null);
            start(async () => setMessage((await save(chosen)).ok ? "Saved." : "Not saved."));
          }}
          className="rounded-full bg-accent px-3 py-1 text-xs font-bold text-on-accent disabled:opacity-60"
        >
          Save
        </button>
        {message ? (
          <span role="status" className="text-muted">
            {message}
          </span>
        ) : null}
      </div>
    </details>
  );
}

export function ControlCenter(props: CenterProps) {
  const { snapshot, changes, syncedAt, stats, statsAt, owner, sourceAvailable } = props;
  const router = useRouter();
  const params = useSearchParams();
  const section = (SECTIONS.some((s) => s.id === params.get("s")) ? params.get("s") : "overview") as SectionId;
  const [flowId, setFlowId] = useState(snapshot?.notes.flows[0]?.id ?? "");
  const [selected, setSelected] = useState<Details | null>(null);
  const [monitor, setMonitor] = useState<Monitor | null>(null);
  const [monitorError, setMonitorError] = useState<string | null>(null);
  const [syncing, startSync] = useTransition();
  const [message, setMessage] = useState<{ tone: "good" | "bad"; text: string } | null>(null);

  const check = useCallback(async () => {
    try {
      const res = await fetch("/architecture/monitor", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setMonitor((await res.json()) as Monitor);
      setMonitorError(null);
    } catch {
      setMonitorError("the live check failed");
    }
  }, []);
  useEffect(() => {
    const first = setTimeout(() => void check(), 0);
    const timer = setInterval(() => void check(), 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [check]);

  // Live dots don't redraw the diagram every 30 s: only the first answer, or a new section, lays it out again.
  const [monitorForGraph, setMonitorForGraph] = useState<Monitor | null>(null);
  if (monitor && !monitorForGraph) setMonitorForGraph(monitor);
  const graph = useMemo(
    () => (snapshot ? graphFor(section, snapshot, monitorForGraph, flowId) : null),
    [section, snapshot, monitorForGraph, flowId]
  );

  const go = (s: SectionId) => {
    setSelected(null);
    const next = new URLSearchParams(params);
    next.set("s", s);
    router.replace(`/architecture?${next}`, { scroll: false });
  };

  const flow = snapshot?.notes.flows.find((f) => f.id === flowId);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-muted">Developer only · {owner ? "you're an owner" : "read only"}</p>
          <h1 className="text-4xl font-extrabold tracking-tight">Architecture Control Center</h1>
          <p className="mt-1 text-muted">
            The system as the code and the live services show it. Last sync: <When iso={syncedAt} />.
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <button
            type="button"
            disabled={syncing || props.syncing || !sourceAvailable}
            onClick={() =>
              startSync(async () => {
                const r = await props.sync();
                setMessage(
                  r.ok
                    ? {
                        tone: "good",
                        text: `Synced: ${r.changes.added.length} added, ${r.changes.removed.length} removed, ${r.changes.warnings.length} note(s) to update.`,
                      }
                    : { tone: "bad", text: r.message }
                );
                router.refresh();
              })
            }
            className="flex items-center gap-2 rounded-full bg-gradient-to-br from-accent to-accent-strong px-6 py-3 font-extrabold tracking-wide text-on-accent shadow-button transition hover:-translate-y-0.5 disabled:opacity-60"
          >
            <span aria-hidden="true" className={syncing ? "animate-spin" : ""}>
              ⟳
            </span>
            {syncing || props.syncing ? "SYNCING…" : "SYNC UP"}
          </button>
          {!sourceAvailable ? (
            <p className="text-xs text-bad">Source not available here: showing the last snapshot.</p>
          ) : null}
          {message ? (
            <p
              role="status"
              className={`max-w-sm text-right text-xs ${message.tone === "good" ? "text-good" : "text-bad"}`}
            >
              {message.text}
            </p>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        {(Object.keys(SOURCE) as Source[]).map((s) => (
          <span key={s} className={`rounded-full px-2.5 py-1 font-bold ${SOURCE[s].chip}`}>
            {SOURCE[s].label} <span className="font-normal opacity-80">{SOURCE[s].note}</span>
          </span>
        ))}
        <span className="rounded-full bg-paper px-2.5 py-1 font-bold text-muted">
          📸 Snapshot <span className="font-normal">Docker figures from pnpm arch:stats</span>
        </span>
      </div>

      {changes ? <ChangesPanel changes={changes} syncedAt={syncedAt} /> : null}

      <div className="flex flex-col gap-5 lg:flex-row">
        <nav aria-label="Architecture sections" className="shrink-0 lg:w-56">
          <ul className="flex gap-1 overflow-x-auto rounded-3xl border border-line/70 bg-surface p-2 shadow-soft lg:sticky lg:top-4 lg:flex-col">
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  aria-current={section === s.id ? "page" : undefined}
                  onClick={() => go(s.id)}
                  className="flex w-full items-center gap-2 rounded-2xl px-3 py-2 text-left text-sm font-semibold whitespace-nowrap hover:bg-accent-soft hover:text-accent aria-[current=page]:bg-accent aria-[current=page]:text-on-accent"
                >
                  <span aria-hidden="true">{s.icon}</span>
                  {s.name}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <div>
            <h2 className="text-2xl font-extrabold">{SECTIONS.find((s) => s.id === section)?.name}</h2>
            <p className="text-sm text-muted">{INTRO[section]}</p>
          </div>

          {!snapshot ? (
            <div className="rounded-3xl border border-dashed border-line bg-surface p-10 text-center">
              <p className="text-lg font-bold">Nothing drawn yet</p>
              <p className="text-muted">Press SYNC UP to scan the project and draw the architecture.</p>
            </div>
          ) : section === "monitoring" ? (
            <MonitoringView monitor={monitor} stats={stats} statsAt={statsAt} error={monitorError} />
          ) : section === "debt" ? (
            <DebtView snapshot={snapshot} onSelect={setSelected} />
          ) : section === "roadmap" ? (
            <RoadmapView snapshot={snapshot} />
          ) : (
            <>
              {section === "dataflow" ? (
                <div className="flex flex-col gap-2">
                  <div role="radiogroup" aria-label="Flow" className="flex flex-wrap gap-2">
                    {snapshot.notes.flows.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        role="radio"
                        aria-checked={flowId === f.id}
                        onClick={() => {
                          setSelected(null);
                          setFlowId(f.id);
                        }}
                        style={{ borderColor: f.color, ...(flowId === f.id ? { backgroundColor: f.color } : {}) }}
                        className={`flex items-center gap-1.5 rounded-full border-2 bg-surface px-3 py-1 text-sm font-semibold aria-checked:text-white ${f.status !== "built" ? "border-dashed" : ""}`}
                      >
                        <span
                          style={{ backgroundColor: f.color }}
                          className="grid size-5 place-items-center rounded-full text-[10px] font-bold text-white"
                        >
                          {f.badge}
                        </span>
                        <span>{f.name}</span>
                        {f.status !== "built" ? <span className="text-xs opacity-75">({f.status})</span> : null}
                      </button>
                    ))}
                  </div>
                  {flow ? (
                    <p className="text-sm">
                      <Chips sources={flow.status === "planned" ? ["proposed"] : ["written"]} /> {flow.summary}
                    </p>
                  ) : null}
                </div>
              ) : null}
              <Legend />
              <div className="flex flex-col gap-4 xl:flex-row">
                <div className="min-w-0 flex-1">
                  {graph && graph.nodes.length ? (
                    <Diagram graph={graph} onSelect={setSelected} />
                  ) : (
                    <p className="rounded-3xl border border-dashed border-line bg-surface p-10 text-center text-muted">
                      Nothing to draw here yet{flow?.status === "planned" ? ": this flow isn’t in the code." : "."}
                    </p>
                  )}
                </div>
                {selected ? <DetailsPanel details={selected} onClose={() => setSelected(null)} /> : null}
              </div>
              {section === "dataflow" && flow?.steps.length ? (
                <ol className="grid gap-2 md:grid-cols-2">
                  {flow.steps.map((st, i) => (
                    <li
                      key={i}
                      className="flex items-start gap-2 rounded-2xl border border-line/70 bg-surface px-3 py-2 text-sm shadow-soft"
                    >
                      <span
                        style={{ backgroundColor: flow.color }}
                        className="grid min-w-7 place-items-center rounded-full px-1 text-xs font-bold text-white"
                      >
                        {flow.badge}
                        {i + 1}
                      </span>
                      <span>
                        <b>{st.from}</b> → <b>{st.to}</b>: {st.label}
                      </span>
                    </li>
                  ))}
                </ol>
              ) : null}
            </>
          )}
          {(section === "monitoring" || section === "debt" || section === "roadmap") && selected ? (
            <DetailsPanel details={selected} onClose={() => setSelected(null)} />
          ) : null}
        </div>
      </div>

      {owner ? <AccessSetting roles={props.accessRoles} save={props.saveAccess} /> : null}
    </div>
  );
}
