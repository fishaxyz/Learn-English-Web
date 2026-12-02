import type { Monitor, NodeKind, Snapshot } from "./types";

/**
 * Turns a snapshot into the boxes and arrows of each Control Center diagram (ADR 0025). Pure: the browser lays
 * them out with ELK and draws them with React Flow.
 */

/** Where a fact comes from: measured now, read from the code, written by hand, or only a plan. */
export type Source = "live" | "scanned" | "written" | "proposed";

export type Details = {
  title: string;
  kind: string;
  sources: Source[];
  description?: string;
  facts: [string, string][];
  paths: string[];
};

export type GNode = {
  id: string;
  label: string;
  sub?: string;
  /** The small tag at the top left: where it runs ("docker", "host", "table"…). */
  tag?: string;
  kind: NodeKind | "group" | "folder";
  parent?: string;
  /** A group starts folded (its boxes hidden) until opened. */
  folded?: boolean;
  /** Dashed frame (a boundary, or something not built). */
  dashed?: boolean;
  status?: "up" | "down" | "unknown";
  details: Details;
};

export type GEdge = {
  id: string;
  source: string;
  target: string;
  label?: string;
  /** A numbered step (R1, C2…) drawn in a circle. */
  badge?: string;
  color?: string;
  dashed?: boolean;
};

/** Layout direction: DOWN (top to bottom, easiest to follow) unless a view asks otherwise. */
export type Graph = { nodes: GNode[]; edges: GEdge[]; direction?: "RIGHT" | "DOWN" };

const fmtBytes = (n: number) =>
  n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1e3)} kB`;

const group = (id: string, label: string, tag: string, extra: Partial<GNode> = {}): GNode => ({
  id,
  label,
  tag,
  kind: "group",
  dashed: true,
  details: { title: label, kind: "Boundary", sources: ["scanned"], facts: [], paths: [] },
  ...extra,
});

/** The Docker services and the outside things, with their boundaries: shared by several diagrams. */
function systemNodes(s: Snapshot, m: Monitor | null): GNode[] {
  const { scan, notes } = s;
  const live = new Map(m?.services.map((x) => [x.id, x]) ?? []);
  const nodes: GNode[] = [
    group("g-browser", "Browsers", "users"),
    group("g-host", "This Mac", "host"),
    group("g-compose", `Docker compose · ${scan.compose.project}`, "compose"),
    group("g-outside", "Outside services", "internet"),
  ];
  for (const svc of scan.compose.services) {
    const note = notes.services[svc.name];
    const l = live.get(svc.name);
    nodes.push({
      id: svc.name,
      label: svc.name,
      sub: svc.ports.map((p) => `:${p.split(":").at(-2)}`).join(" ") || (svc.command ? "runs once" : "internal"),
      tag: "container",
      kind: note?.kind ?? "platform",
      parent: "g-compose",
      status: l?.status,
      details: {
        title: svc.name,
        kind: "Docker service",
        sources: l ? ["scanned", "written", "live"] : ["scanned", "written"],
        description: note?.description,
        facts: [
          ["Built from", svc.build ?? "—"],
          ["Image", svc.image ?? "built here"],
          ["Ports (host:container)", svc.ports.join(", ") || "none published"],
          ["Starts after", svc.dependsOn.map((d) => `${d.service} (${d.condition})`).join(", ") || "—"],
          ["Volumes", svc.volumes.map((v) => `${v.source} → ${v.target}`).join(", ") || "—"],
          ["Health check", svc.healthcheck ? "yes" : "no"],
          ["Settings (names only)", svc.envKeys.join(", ") || "—"],
          ...(l ? ([["Live", `${l.status} · ${l.detail}`]] as [string, string][]) : []),
        ],
        paths: note?.paths ?? [],
      },
    });
  }
  for (const v of scan.compose.volumes) {
    nodes.push({
      id: v,
      label: v,
      sub: "named volume",
      tag: "volume",
      kind: "store",
      parent: "g-compose",
      details: {
        title: `Volume ${v}`,
        kind: "Docker volume",
        sources: ["scanned"],
        facts: [
          [
            "Mounted by",
            scan.compose.services
              .flatMap((x) => x.volumes.filter((y) => y.source === v).map((y) => `${x.name} at ${y.target}`))
              .join(", ") || "—",
          ],
        ],
        paths: ["infrastructure/docker-compose.yml"],
      },
    });
  }
  for (const n of notes.nodes) {
    const l = live.get(n.id);
    nodes.push({
      id: n.id,
      label: n.name,
      tag: n.boundary === "host" ? "host" : n.boundary === "browser" ? "user" : "internet",
      kind: n.kind,
      parent: n.boundary === "host" ? "g-host" : n.boundary === "browser" ? "g-browser" : "g-outside",
      status: l?.status,
      details: {
        title: n.name,
        kind: n.boundary === "outside" ? "Outside service" : n.boundary === "host" ? "On this Mac" : "Browser",
        sources: l ? ["written", "live"] : ["written"],
        description: n.description,
        facts: l ? [["Live", `${l.status} · ${l.detail}`]] : [],
        paths: n.paths ?? [],
      },
    });
  }
  return nodes;
}

function overview(s: Snapshot, m: Monitor | null): Graph {
  const nodes = systemNodes(s, m);
  const edges = s.notes.connections.map((c, i) => ({
    id: `c${i}`,
    source: c.from,
    target: c.to,
    label: c.protocol,
  }));
  return { nodes, edges };
}

function connections(s: Snapshot, m: Monitor | null): Graph {
  const nodes = systemNodes(s, m);
  const edges = s.notes.connections.map((c, i) => ({
    id: `c${i}`,
    source: c.from,
    target: c.to,
    badge: String(i + 1),
    label: `${c.label} · ${c.protocol}`,
    color: c.protocol.includes("HTTPS") || c.protocol.includes("OAuth") ? "#b4294f" : undefined,
  }));
  return { nodes, edges };
}

function docker(s: Snapshot, m: Monitor | null): Graph {
  const nodes = systemNodes(s, m).filter(
    (n) => n.parent === "g-compose" || n.id === "g-compose" || n.id === "llama" || n.id === "g-host"
  );
  const edges: GEdge[] = [];
  for (const svc of s.scan.compose.services) {
    for (const d of svc.dependsOn)
      edges.push({
        id: `d-${svc.name}-${d.service}`,
        source: svc.name,
        target: d.service,
        label: `after: ${d.condition}`,
        dashed: true,
      });
    for (const v of svc.volumes.filter((x) => x.named))
      edges.push({
        id: `v-${svc.name}-${v.source}`,
        source: svc.name,
        target: v.source,
        label: v.target,
        color: "#1f5fae",
      });
    if (svc.extraHosts.includes("host.docker.internal"))
      edges.push({
        id: `h-${svc.name}`,
        source: svc.name,
        target: "llama",
        label: "host.docker.internal",
        color: "#8a5a00",
      });
  }
  return { nodes, edges };
}

function structure(s: Snapshot): Graph {
  const nodes: GNode[] = [];
  const edges: GEdge[] = [];
  const wsByPath = new Map(s.scan.workspaces.map((w) => [w.path, w]));
  for (const top of s.scan.tree) {
    nodes.push({
      id: `t-${top.path}`,
      label: `${top.name}/`,
      sub: `${top.files} files`,
      tag: "folder",
      kind: "group",
      details: {
        title: `${top.path}/`,
        kind: "Folder",
        sources: ["scanned"],
        facts: [["Files", String(top.files)]],
        paths: [`${top.path}/`],
      },
    });
    for (const child of top.children) {
      const ws = wsByPath.get(child.path);
      nodes.push({
        id: `t-${child.path}`,
        label: ws?.name ?? `${child.name}/`,
        sub: `${child.files} files${child.children.length ? ` · ${child.children.length} folders` : ""}`,
        tag: ws ? ws.kind : "folder",
        kind: ws ? (ws.kind === "app" ? "entry" : ws.kind === "service" ? "job" : "platform") : "folder",
        parent: `t-${top.path}`,
        details: {
          title: ws?.name ?? `${child.path}/`,
          kind: ws ? `Workspace (${ws.kind})` : "Folder",
          sources: ws && s.notes.workspaces[ws.name] ? ["scanned", "written"] : ["scanned"],
          description: ws ? s.notes.workspaces[ws.name] : undefined,
          facts: [
            ["Files", String(child.files)],
            ["Folders inside", child.children.map((c) => `${c.name} (${c.files})`).join(", ") || "—"],
            ...(ws
              ? ([["Dependencies", ws.dependencies.map((d) => `${d.name} ${d.version}`).join(", ") || "—"]] as [
                  string,
                  string,
                ][])
              : []),
          ],
          paths: [`${child.path}/`],
        },
      });
    }
  }
  // Which workspace uses which: the monorepo's own links.
  const byName = new Map(s.scan.workspaces.map((w) => [w.name, w]));
  for (const w of s.scan.workspaces)
    for (const d of w.dependencies)
      if (byName.has(d.name))
        edges.push({
          id: `w-${w.name}-${d.name}`,
          source: `t-${w.path}`,
          target: `t-${byName.get(d.name)?.path}`,
          color: "#7357f6",
        });
  return { nodes, edges };
}

function frontend(s: Snapshot): Graph {
  const nodes: GNode[] = [
    group("g-website", "Website · apps/website", "next.js", { dashed: false }),
    group("g-dashboard", "CMS · apps/dashboard", "next.js", { dashed: false }),
    group("g-ui", "Shared UI · packages/ui", "package", { dashed: false }),
    group("g-patterns", "How it works", "notes"),
  ];
  for (const r of s.scan.routes.filter((x) => x.kind !== "layout")) {
    nodes.push({
      id: `r-${r.app}-${r.path}-${r.kind}`,
      label: r.path,
      sub: r.kind === "route" ? "API route" : "page",
      tag: r.kind,
      kind: r.kind === "route" ? "api" : "entry",
      parent: r.app === "website" ? "g-website" : "g-dashboard",
      details: {
        title: r.path,
        kind: `${r.app === "website" ? "Website" : "CMS"} ${r.kind}`,
        sources: ["scanned"],
        facts: [],
        paths: [r.file],
      },
    });
  }
  for (const app of ["website", "dashboard", "ui"] as const) {
    const list = s.scan.components.filter((c) => c.app === app);
    const id = `cmp-${app}`;
    nodes.push({
      id,
      label: `Components (${list.length})`,
      sub: `${list.filter((c) => c.client).length} run in the browser`,
      tag: "folder",
      kind: "group",
      folded: true,
      parent: app === "website" ? "g-website" : app === "dashboard" ? "g-dashboard" : "g-ui",
      details: { title: `${app} components`, kind: "Components", sources: ["scanned"], facts: [], paths: [] },
    });
    for (const c of list)
      nodes.push({
        id: `c-${c.file}`,
        label: c.name,
        tag: c.client ? "client" : "server",
        kind: c.client ? "entry" : "platform",
        parent: id,
        details: {
          title: c.name,
          kind: c.client ? "Client component (runs in the browser)" : "Server component",
          sources: ["scanned"],
          facts: [],
          paths: [c.file],
        },
      });
  }
  for (const f of s.notes.frontend)
    nodes.push({
      id: `f-${f.id}`,
      label: f.name,
      tag: "pattern",
      kind: "platform",
      parent: "g-patterns",
      details: {
        title: f.name,
        kind: "How it works",
        sources: ["written"],
        description: f.description,
        facts: [],
        paths: f.paths ?? [],
      },
    });
  for (const n of ["api", "learner", "editor"]) {
    const sys = systemNodes(s, null).find((x) => x.id === n);
    if (sys) nodes.push({ ...sys, parent: undefined });
  }
  const edges: GEdge[] = [
    { id: "e1", source: "learner", target: "g-website", label: "HTTP :3400" },
    { id: "e2", source: "editor", target: "g-dashboard", label: "HTTP :3401" },
    { id: "e3", source: "g-website", target: "api", label: "GraphQL (server side)" },
    { id: "e4", source: "g-dashboard", target: "api", label: "GraphQL as the editor" },
    { id: "e5", source: "g-website", target: "g-ui", label: "imports", dashed: true },
    { id: "e6", source: "g-dashboard", target: "g-ui", label: "imports", dashed: true },
  ];
  return { nodes, edges };
}

const MODULE_OF_FILE: Record<string, string> = { "chunk-translations": "translations", identity: "sites", health: "" };
const MODULE_OF_JOB: Record<string, string> = {
  tts: "audio",
  vocab: "lexicon",
  questions: "assessment",
  translations: "translations",
  dictionary: "dictionary",
  analysis: "analysis",
};

function backend(s: Snapshot): Graph {
  const nodes: GNode[] = [
    group("g-api", "API · apps/api", "container", { dashed: false }),
    group("g-modules", "Modules", "apps/api/src/modules", { parent: "g-api", dashed: false }),
    group("g-gql", "GraphQL schema", "packages/graphql", { parent: "g-api", folded: true, dashed: false }),
    group("g-worker", "Worker · services/python-engine", "container", { dashed: false }),
    group("g-patterns", "Patterns", "notes"),
  ];
  for (const mod of s.scan.apiModules)
    nodes.push({
      id: `m-${mod.name}`,
      label: mod.name,
      sub: `${mod.files.length} file${mod.files.length === 1 ? "" : "s"}`,
      tag: "module",
      kind: "api",
      parent: "g-modules",
      details: {
        title: `Module ${mod.name}`,
        kind: "API module",
        sources: s.notes.apiModules[mod.name] ? ["scanned", "written"] : ["scanned"],
        description: s.notes.apiModules[mod.name],
        facts: [["Files", mod.files.map((f) => f.split("/").pop()).join(", ")]],
        paths: [mod.path],
      },
    });
  const edges: GEdge[] = [];
  for (const g of s.scan.graphql) {
    const base = g.file.split("/").pop()?.replace(".graphql", "") ?? "";
    if (!g.queries.length && !g.mutations.length) continue;
    nodes.push({
      id: `g-${base}`,
      label: `${base}.graphql`,
      sub: `${g.queries.length} queries · ${g.mutations.length} mutations`,
      tag: "sdl",
      kind: "api",
      parent: "g-gql",
      details: {
        title: `${base}.graphql`,
        kind: "GraphQL schema file",
        sources: ["scanned"],
        facts: [
          ["Queries", g.queries.join(", ") || "—"],
          ["Mutations", g.mutations.join(", ") || "—"],
          ["Types", g.types.join(", ") || "—"],
        ],
        paths: [g.file],
      },
    });
    const mod = MODULE_OF_FILE[base] ?? base;
    if (mod && s.scan.apiModules.some((x) => x.name === mod))
      edges.push({ id: `gm-${base}`, source: `g-${base}`, target: `m-${mod}`, dashed: true });
  }
  for (const j of s.scan.jobs) {
    nodes.push({
      id: `j-${j.type}`,
      label: j.type,
      sub: j.handler ?? undefined,
      tag: "job",
      kind: "job",
      parent: "g-worker",
      details: {
        title: `Job ${j.type}`,
        kind: "Worker job type",
        sources: ["scanned"],
        facts: [["Handler", j.handler ?? "—"]],
        paths: ["services/python-engine/src/content_engine/jobs.py"],
      },
    });
    const mod = MODULE_OF_JOB[j.type.split(".")[0] ?? ""];
    if (mod)
      edges.push({ id: `jm-${j.type}`, source: `m-${mod}`, target: `j-${j.type}`, label: "queues", color: "#1d7a45" });
  }
  for (const b of s.notes.backend)
    nodes.push({
      id: `b-${b.id}`,
      label: b.name,
      tag: "pattern",
      kind: "platform",
      parent: "g-patterns",
      details: {
        title: b.name,
        kind: "Pattern",
        sources: ["written"],
        description: b.description,
        facts: [],
        paths: b.paths ?? [],
      },
    });
  return { nodes, edges };
}

/** Nearly every table links to its site and to users (who made it): drawn, those links hide all the others. */
const COMMON = new Set(["sites", "users"]);

function database(s: Snapshot, m: Monitor | null): Graph {
  const sizes = new Map(m?.database.tables.map((t) => [t.name, t]) ?? []);
  const nodes: GNode[] = [];
  for (const file of [...new Set(s.scan.tables.map((t) => t.file))].sort()) {
    const base = file.split("/").pop() ?? file;
    nodes.push({
      id: `f-${base}`,
      label: base,
      sub: s.notes.tableGroups[base],
      tag: "schema",
      kind: "group",
      dashed: false,
      details: {
        title: base,
        kind: "Schema file",
        sources: s.notes.tableGroups[base] ? ["scanned", "written"] : ["scanned"],
        description: s.notes.tableGroups[base],
        facts: [
          [
            "Tables",
            s.scan.tables
              .filter((t) => t.file === file)
              .map((t) => t.name)
              .join(", "),
          ],
        ],
        paths: [file],
      },
    });
  }
  for (const t of s.scan.tables) {
    const live = sizes.get(t.name);
    nodes.push({
      id: `t-${t.name}`,
      label: t.name,
      sub: `${t.columns.length} columns${live ? ` · ${fmtBytes(live.bytes)}` : ""}`,
      tag: "table",
      kind: "store",
      parent: `f-${t.file.split("/").pop()}`,
      details: {
        title: t.name,
        kind: "Table",
        sources: live ? ["scanned", "live"] : ["scanned"],
        facts: [
          ["Columns", t.columns.join(", ")],
          ["Links to", t.references.map((r) => `${r.column} → ${r.table}`).join(", ") || "—"],
          ...(live
            ? ([["Size now", `${fmtBytes(live.bytes)} · about ${live.rows.toLocaleString()} rows`]] as [
                string,
                string,
              ][])
            : []),
        ],
        paths: [t.file],
      },
    });
  }
  const names = new Set(s.scan.tables.map((t) => t.name));
  const edges: GEdge[] = [];
  for (const t of s.scan.tables)
    for (const r of t.references)
      if (
        names.has(r.table) &&
        r.table !== t.name &&
        !COMMON.has(r.table) &&
        !edges.some((e) => e.source === `t-${t.name}` && e.target === `t-${r.table}`)
      )
        edges.push({ id: `fk-${t.name}-${r.column}`, source: `t-${t.name}`, target: `t-${r.table}`, color: "#a5a1c2" });
  return { nodes, edges, direction: "DOWN" };
}

export function flowGraph(s: Snapshot, flowId: string, m: Monitor | null): Graph {
  const flow = s.notes.flows.find((f) => f.id === flowId) ?? s.notes.flows[0];
  if (!flow) return { nodes: [], edges: [] };
  const all = systemNodes(s, m);
  const used = new Set(flow.steps.flatMap((x) => [x.from, x.to]));
  const nodes = all.filter((n) => used.has(n.id));
  const parents = new Set(nodes.map((n) => n.parent).filter(Boolean));
  nodes.unshift(...all.filter((n) => parents.has(n.id)));
  const edges = flow.steps.map((st, i) => ({
    id: `s${i}`,
    source: st.from,
    target: st.to,
    badge: `${flow.badge}${i + 1}`,
    label: st.label,
    color: flow.color,
    dashed: flow.status !== "built",
  }));
  return { nodes, edges };
}

function ai(s: Snapshot, m: Monitor | null): Graph {
  const nodes: GNode[] = [
    group("g-host", "This Mac", "host"),
    group("g-worker", "Worker container", "container", { dashed: false }),
    group("g-outside", "Outside services", "internet"),
  ];
  const where: Record<string, string> = { qwen: "g-host", spacy: "g-worker", tts: "g-outside", fakes: "g-worker" };
  const live = m?.services.find((x) => x.id === "llama");
  for (const a of s.notes.ai)
    nodes.push({
      id: `a-${a.id}`,
      label: a.name,
      tag: a.id === "qwen" ? "host :8400" : a.id === "tts" ? "internet" : "python",
      kind: a.id === "tts" ? "external" : "job",
      parent: where[a.id] ?? "g-worker",
      status: a.id === "qwen" ? live?.status : undefined,
      details: {
        title: a.name,
        kind: "AI / NLP",
        sources: a.id === "qwen" && live ? ["written", "live"] : ["written"],
        description: a.description,
        facts: [
          ...Object.entries(a.details ?? {}),
          ...(a.id === "qwen" && live ? ([["Live", `${live.status} · ${live.detail}`]] as [string, string][]) : []),
        ],
        paths: a.paths ?? [],
      },
    });
  const edges: GEdge[] = [];
  for (const j of s.scan.jobs) {
    nodes.push({
      id: `j-${j.type}`,
      label: j.type,
      tag: "job",
      kind: "job",
      parent: "g-worker",
      details: {
        title: `Job ${j.type}`,
        kind: "Worker job type",
        sources: ["scanned"],
        facts: [["Handler", j.handler ?? "—"]],
        paths: ["services/python-engine/src/content_engine/jobs.py"],
      },
    });
    for (const a of s.notes.ai)
      if ((a.details?.["Jobs"] ?? "").split(/,\s*/).includes(j.type))
        edges.push({
          id: `ja-${j.type}-${a.id}`,
          source: `j-${j.type}`,
          target: `a-${a.id}`,
          color: a.id === "tts" ? "#b4294f" : a.id === "qwen" ? "#8a5a00" : "#1d7a45",
        });
  }
  return { nodes, edges };
}

function storage(s: Snapshot, m: Monitor | null): Graph {
  const nodes: GNode[] = [];
  const edges: GEdge[] = [];
  const sys = systemNodes(s, m);
  for (const id of ["api", "dashboard", "website", "worker", "postgres", "learner"]) {
    const n = sys.find((x) => x.id === id);
    if (n) nodes.push({ ...n, parent: undefined });
  }
  for (const st of s.notes.storage) {
    const facts: [string, string][] = [];
    if (st.id === "pg" && m) facts.push(["Database size now", fmtBytes(m.database.sizeBytes)]);
    if (st.id === "media-files" && m)
      for (const x of m.media) facts.push([x.kind, `${x.files} files · ${fmtBytes(x.bytes)}`]);
    if (st.id === "browser") for (const k of s.scan.browserKeys) facts.push([k.key, k.file]);
    nodes.push({
      id: `s-${st.id}`,
      label: st.name,
      tag: "storage",
      kind: "store",
      dashed: st.status === "planned" || st.status === "proposed",
      details: {
        title: st.name,
        kind: "Storage",
        sources: [
          ...(facts.length && st.id !== "browser" ? (["live"] as Source[]) : []),
          st.id === "browser" ? "scanned" : "written",
          "written",
        ].filter((x, i, a) => a.indexOf(x) === i) as Source[],
        description: st.description,
        facts,
        paths: st.paths ?? [],
      },
    });
  }
  const link = (a: string, b: string, label: string) => edges.push({ id: `${a}-${b}`, source: a, target: b, label });
  link("postgres", "s-pg", "rows");
  link("api", "postgres", "SQL");
  link("dashboard", "postgres", "sessions");
  link("api", "s-media-files", "read / write files");
  link("worker", "api", "uploads audio");
  link("api", "s-downloads-cache", "PDF / Word in memory");
  link("website", "api", "reads");
  link("learner", "s-browser", "localStorage");
  return { nodes, edges };
}

export const SECTIONS = [
  { id: "overview", name: "System Overview", icon: "🗺️" },
  { id: "structure", name: "Project Structure", icon: "🗂️" },
  { id: "docker", name: "Docker Infrastructure", icon: "🐳" },
  { id: "frontend", name: "Frontend Architecture", icon: "🖥️" },
  { id: "backend", name: "Backend Architecture", icon: "⚙️" },
  { id: "database", name: "Database Architecture", icon: "🗄️" },
  { id: "connections", name: "Service Connections", icon: "🔌" },
  { id: "dataflow", name: "Data Flow", icon: "🔀" },
  { id: "ai", name: "AI & NLP", icon: "🧠" },
  { id: "storage", name: "Storage", icon: "💾" },
  { id: "monitoring", name: "Service Monitoring", icon: "📈" },
  { id: "debt", name: "Technical Debt", icon: "🧹" },
  { id: "roadmap", name: "Roadmap", icon: "🧭" },
] as const;
export type SectionId = (typeof SECTIONS)[number]["id"];

/** The diagram for a section (monitoring, debt and roadmap are lists, not diagrams). */
export function graphFor(section: SectionId, s: Snapshot, m: Monitor | null, flowId: string): Graph | null {
  switch (section) {
    case "overview":
      return overview(s, m);
    case "structure":
      return structure(s);
    case "docker":
      return docker(s, m);
    case "frontend":
      return frontend(s);
    case "backend":
      return backend(s);
    case "database":
      return database(s, m);
    case "connections":
      return connections(s, m);
    case "dataflow":
      return flowGraph(s, flowId, m);
    case "ai":
      return ai(s, m);
    case "storage":
      return storage(s, m);
    default:
      return null;
  }
}

export { fmtBytes };
