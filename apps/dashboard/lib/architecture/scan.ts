import "server-only";
import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { parse } from "yaml";
import type {
  Adr,
  ApiModule,
  Changes,
  Component,
  ComposeService,
  GraphqlFile,
  JobType,
  Notes,
  Route,
  Scan,
  Snapshot,
  Table,
  TreeNode,
  Workspace,
} from "./types";

/**
 * SYNC UP's scanner (ADR 0025). It reads the project through a read-only mount of approved folders only
 * (ARCH_SOURCE_DIR; see infrastructure/docker-compose.yml) and never opens anything that could hold a secret.
 */

/** Folders the scan may read: the same list the dashboard container mounts. */
export const APPROVED = ["apps", "packages", "services", "infrastructure", "docs", "e2e", "package.json"] as const;
const SKIP_DIRS = new Set([
  "node_modules",
  ".next",
  ".venv",
  "dist",
  "build",
  ".turbo",
  "__pycache__",
  ".pytest_cache",
  ".ruff_cache",
  "test-results",
  ".git",
  "coverage",
]);
/** Never read, even inside the approved folders. */
const SECRET = /(^|\/)\.env[^/]*$|\.(pem|key|p12|pfx|crt)$|(^|\/)id_(rsa|ed25519)|secret/i;

/** Where the project is: the read-only mount in Docker, or the repository when the dashboard runs with `pnpm dev`. */
export function sourceDir(): string | null {
  const candidates = [process.env["ARCH_SOURCE_DIR"], resolve(process.cwd(), "../.."), process.cwd()];
  for (const dir of candidates) {
    if (dir && existsSync(join(dir, "apps")) && existsSync(join(dir, "infrastructure", "docker-compose.yml")))
      return dir;
  }
  return null;
}

const allowed = (root: string, file: string) => {
  const rel = relative(root, file);
  return !rel.startsWith("..") && APPROVED.some((a) => rel === a || rel.startsWith(`${a}/`)) && !SECRET.test(rel);
};

async function read(root: string, rel: string): Promise<string | null> {
  const file = join(root, rel);
  if (!allowed(root, file) || !existsSync(file)) return null;
  return readFile(file, "utf8");
}

/** Every file under `rel` (relative paths), skipping build output, dependencies and secrets. */
async function walk(root: string, rel: string): Promise<string[]> {
  const out: string[] = [];
  const dir = join(root, rel);
  if (!existsSync(dir)) return out;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const path = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...(await walk(root, path)));
    else if (entry.isFile() && allowed(root, join(root, path))) out.push(path);
  }
  return out;
}

async function workspaces(root: string): Promise<Workspace[]> {
  const out: Workspace[] = [];
  for (const area of ["apps", "packages"] as const) {
    const dir = join(root, area);
    if (!existsSync(dir)) continue;
    for (const name of (await readdir(dir)).sort()) {
      const text = await read(root, `${area}/${name}/package.json`);
      if (!text) continue;
      const pkg = JSON.parse(text) as { name?: string; dependencies?: Record<string, string> };
      out.push({
        name: pkg.name ?? name,
        path: `${area}/${name}`,
        kind: area === "apps" ? "app" : "package",
        dependencies: Object.entries(pkg.dependencies ?? {}).map(([n, version]) => ({ name: n, version })),
      });
    }
  }
  const services = join(root, "services");
  if (existsSync(services)) {
    for (const name of (await readdir(services)).sort()) {
      const text = await read(root, `services/${name}/pyproject.toml`);
      if (!text) continue;
      const deps = text.match(/dependencies\s*=\s*\[([\s\S]*?)\]/)?.[1] ?? "";
      out.push({
        name: text.match(/^name\s*=\s*"([^"]+)"/m)?.[1] ?? name,
        path: `services/${name}`,
        kind: "service",
        dependencies: [...deps.matchAll(/"([A-Za-z0-9_.\-[\]]+)\s*([=<>!~]=?\s*[^"]*)?"/g)].map((m) => ({
          name: m[1] ?? "",
          version: (m[2] ?? "").trim(),
        })),
      });
    }
  }
  return out;
}

type RawService = {
  build?: string | { context?: string; dockerfile?: string };
  image?: string;
  ports?: string[];
  volumes?: string[];
  depends_on?: string[] | Record<string, { condition?: string }>;
  environment?: Record<string, unknown> | string[];
  healthcheck?: unknown;
  command?: string | string[];
  extra_hosts?: string[];
};

async function compose(root: string): Promise<Scan["compose"]> {
  const text = await read(root, "infrastructure/docker-compose.yml");
  if (!text) return { project: "", services: [], volumes: [] };
  const doc = parse(text) as {
    name?: string;
    services?: Record<string, RawService>;
    volumes?: Record<string, unknown>;
  };
  const services: ComposeService[] = Object.entries(doc.services ?? {}).map(([name, s]) => {
    const env = s.environment ?? {};
    const build =
      typeof s.build === "string"
        ? s.build
        : s.build
          ? [s.build.context, s.build.dockerfile].filter(Boolean).join(" · ")
          : null;
    return {
      name,
      build,
      // A pinned digest is long and says nothing to a reader: keep the image and tag.
      image: s.image ? (s.image.split("@")[0] ?? s.image) : null,
      ports: (s.ports ?? []).map(String),
      volumes: (s.volumes ?? []).map((v) => {
        const [source = "", target = ""] = String(v).split(":");
        return { source, target, named: !/^[./~]/.test(source) };
      }),
      dependsOn: Array.isArray(s.depends_on)
        ? s.depends_on.map((service) => ({ service, condition: "started" }))
        : Object.entries(s.depends_on ?? {}).map(([service, v]) => ({
            service,
            condition: (v?.condition ?? "started").replace("service_", ""),
          })),
      envKeys: Array.isArray(env) ? env.map((e) => String(e).split("=")[0] ?? "") : Object.keys(env),
      healthcheck: Boolean(s.healthcheck),
      command: s.command ? (Array.isArray(s.command) ? s.command.join(" ") : s.command) : null,
      extraHosts: (s.extra_hosts ?? []).map((h) => String(h).split(":")[0] ?? ""),
    };
  });
  return { project: doc.name ?? "", services, volumes: Object.keys(doc.volumes ?? {}) };
}

async function routes(root: string): Promise<Route[]> {
  const out: Route[] = [];
  for (const app of ["website", "dashboard"] as const) {
    for (const file of await walk(root, `apps/${app}/app`)) {
      const m = file.match(/\/(page|route|layout)\.tsx?$/);
      if (!m) continue;
      const segments = file
        .slice(`apps/${app}/app`.length, -m[0].length)
        .split("/")
        .filter((s) => s && !/^\(.*\)$/.test(s));
      out.push({ app, path: `/${segments.join("/")}`, file, kind: m[1] as Route["kind"] });
    }
  }
  return out.sort((a, b) => a.app.localeCompare(b.app) || a.path.localeCompare(b.path));
}

async function components(root: string): Promise<Component[]> {
  const out: Component[] = [];
  for (const [app, dir] of [
    ["website", "apps/website/components"],
    ["dashboard", "apps/dashboard/components"],
    ["ui", "packages/ui/src"],
  ] as const) {
    for (const file of await walk(root, dir)) {
      if (!/\.tsx$/.test(file)) continue;
      const text = (await read(root, file)) ?? "";
      out.push({
        app,
        name:
          file
            .split("/")
            .pop()
            ?.replace(/\.tsx$/, "") ?? file,
        file,
        client: /^\s*["']use client["']/.test(text),
      });
    }
  }
  return out;
}

async function apiModules(root: string): Promise<ApiModule[]> {
  const base = "apps/api/src/modules";
  const dir = join(root, base);
  if (!existsSync(dir)) return [];
  const out: ApiModule[] = [];
  for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isDirectory()) {
      out.push({ name: entry.name, path: `${base}/${entry.name}/`, files: await walk(root, `${base}/${entry.name}`) });
    } else if (/\.ts$/.test(entry.name)) {
      out.push({
        name: entry.name.replace(/\.ts$/, ""),
        path: `${base}/${entry.name}`,
        files: [`${base}/${entry.name}`],
      });
    }
  }
  return out;
}

/** The fields of every `type|extend type <Name> { … }` block for that name. */
const fieldsOf = (sdl: string, name: string) =>
  [...sdl.matchAll(new RegExp(`(?:extend\\s+)?type\\s+${name}\\s*\\{([\\s\\S]*?)\\n\\}`, "g"))].flatMap((m) =>
    [...(m[1] ?? "").matchAll(/^\s{2}(\w+)\s*[(:]/gm)].map((f) => f[1] ?? "")
  );

async function graphql(root: string): Promise<GraphqlFile[]> {
  const out: GraphqlFile[] = [];
  for (const file of (await walk(root, "packages/graphql/schema")).sort()) {
    if (!file.endsWith(".graphql")) continue;
    const sdl = ((await read(root, file)) ?? "").replace(/"""[\s\S]*?"""/g, "").replace(/#.*$/gm, "");
    out.push({
      file,
      queries: fieldsOf(sdl, "Query"),
      mutations: fieldsOf(sdl, "Mutation"),
      types: [...sdl.matchAll(/^(?:type|enum|input|union|interface)\s+(\w+)/gm)]
        .map((m) => m[1] ?? "")
        .filter((n) => n !== "Query" && n !== "Mutation"),
    });
  }
  return out;
}

async function jobs(root: string): Promise<JobType[]> {
  const text = (await read(root, "services/python-engine/src/content_engine/jobs.py")) ?? "";
  const list = text.match(/JOB_TYPES[^=]*=\s*[([]([\s\S]*?)[)\]]/)?.[1] ?? "";
  const types = [...list.matchAll(/"([a-z]+\.[a-z]+)"/g)].map((m) => m[1] ?? "");
  const handlers = new Map(
    [...text.matchAll(/job\.type == "([a-z.]+)":\s*\n\s*(?:\w+\s*=\s*)?(?:return\s+)?(?:await\s+)?([\w.]+)\(/g)].map(
      (m) => [m[1] ?? "", m[2] ?? ""]
    )
  );
  return types.map((type) => ({ type, handler: handlers.get(type) ?? null }));
}

const snake = (s: string) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

async function tables(root: string): Promise<Table[]> {
  const files = (await walk(root, "packages/database/src/schema")).filter((f) => f.endsWith(".ts"));
  const sources = await Promise.all(files.map(async (f) => [f, (await read(root, f)) ?? ""] as const));
  // TypeScript names → table names, across files (references point at another file's table).
  const names = new Map<string, string>();
  for (const [, text] of sources)
    for (const m of text.matchAll(/export const (\w+) = pgTable\(\s*"(\w+)"/g)) names.set(m[1] ?? "", m[2] ?? "");
  const out: Table[] = [];
  for (const [file, text] of sources) {
    for (const block of text.split(/\nexport const /).slice(1)) {
      const head = block.match(/^(\w+) = pgTable\(\s*"(\w+)",\s*\{/);
      if (!head) continue;
      const body = block.slice(head[0].length, block.search(/\n\s{0,2}\}\s*(,|\))/));
      const columns = [...body.matchAll(/^\s{2,6}(\w+):\s/gm)].map((m) => snake(m[1] ?? ""));
      const references = [...body.matchAll(/^\s{2,6}(\w+):[^\n]*references\(\(\) => (\w+)\./gm)].map((m) => ({
        column: snake(m[1] ?? ""),
        table: names.get(m[2] ?? "") ?? m[2] ?? "",
      }));
      out.push({ name: head[2] ?? "", file, columns, references });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

async function adrs(root: string): Promise<Adr[]> {
  const out: Adr[] = [];
  for (const file of (await walk(root, "docs/adr")).sort()) {
    if (!file.endsWith(".md")) continue;
    const text = (await read(root, file)) ?? "";
    const title = text.match(/^#\s+ADR\s+(\d+):\s*(.+)$/m);
    if (!title) continue;
    out.push({
      number: title[1] ?? "",
      title: title[2] ?? "",
      status: text.match(/^-\s*Status:\s*(.+)$/m)?.[1]?.trim() ?? "unknown",
      file,
    });
  }
  return out;
}

async function tree(root: string, rel: string, depth: number): Promise<TreeNode> {
  const dir = join(root, rel);
  const node: TreeNode = { name: rel.split("/").pop() ?? rel, path: rel, files: 0, children: [] };
  if (!existsSync(dir) || !(await stat(dir)).isDirectory()) return { ...node, files: 1 };
  for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    if (SKIP_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
    const path = `${rel}/${entry.name}`;
    if (entry.isDirectory()) {
      const child = await tree(root, path, depth - 1);
      node.files += child.files;
      if (depth > 1) node.children.push(child);
    } else if (allowed(root, join(root, path))) node.files += 1;
  }
  return node;
}

async function browserKeys(root: string): Promise<Scan["browserKeys"]> {
  const out = new Map<string, string>();
  for (const dir of ["apps/website", "packages/ui/src"]) {
    for (const file of await walk(root, dir)) {
      if (!/\.(ts|tsx)$/.test(file)) continue;
      for (const m of ((await read(root, file)) ?? "").matchAll(/"(learn-english-web:[a-z-]+)"/g))
        if (!out.has(m[1] ?? "")) out.set(m[1] ?? "", file);
    }
  }
  return [...out].map(([key, file]) => ({ key, file }));
}

/** Reads the whole project. */
export async function scan(root: string): Promise<Scan> {
  const migrationFiles = (await walk(root, "packages/database/migrations")).filter((f) => f.endsWith(".sql")).sort();
  const [ws, comp, rts, comps, mods, gql, jbs, tbls, ads, keys] = await Promise.all([
    workspaces(root),
    compose(root),
    routes(root),
    components(root),
    apiModules(root),
    graphql(root),
    jobs(root),
    tables(root),
    adrs(root),
    browserKeys(root),
  ]);
  const top = ["apps", "packages", "services", "infrastructure", "docs", "e2e"];
  return {
    scannedAt: new Date().toISOString(),
    workspaces: ws,
    compose: comp,
    routes: rts,
    components: comps,
    apiModules: mods,
    graphql: gql,
    jobs: jbs,
    tables: tbls,
    migrations: { count: migrationFiles.length, latest: migrationFiles.at(-1)?.split("/").pop() ?? "" },
    adrs: ads,
    tree: await Promise.all(top.map((t) => tree(root, t, 3))),
    browserKeys: keys,
  };
}

/** The written layer. Its shape is checked loosely: a missing list is empty, never a crash. */
export async function readNotes(root: string): Promise<Notes> {
  const text = await read(root, "docs/architecture/control-center.yaml");
  const raw = (text ? parse(text) : {}) as Partial<Notes>;
  return {
    nodes: raw.nodes ?? [],
    services: raw.services ?? {},
    workspaces: raw.workspaces ?? {},
    apiModules: raw.apiModules ?? {},
    tableGroups: raw.tableGroups ?? {},
    connections: raw.connections ?? [],
    flows: raw.flows ?? [],
    ai: raw.ai ?? [],
    storage: raw.storage ?? [],
    frontend: raw.frontend ?? [],
    backend: raw.backend ?? [],
    debt: raw.debt ?? [],
    roadmap: raw.roadmap ?? [],
  };
}

/** Every named thing in a scan, for comparing two syncs ("Table jobs", "Website page /reading"). */
function inventory(s: Scan): Set<string> {
  return new Set([
    ...s.compose.services.map((x) => `Docker service ${x.name}`),
    ...s.compose.volumes.map((x) => `Docker volume ${x}`),
    ...s.workspaces.map((x) => `Workspace ${x.name}`),
    ...s.routes
      .filter((r) => r.kind !== "layout")
      .map((r) => `${r.app === "website" ? "Website" : "CMS"} ${r.kind} ${r.path}`),
    ...s.apiModules.map((x) => `API module ${x.name}`),
    ...s.graphql.flatMap((g) => [...g.queries.map((q) => `Query ${q}`), ...g.mutations.map((m) => `Mutation ${m}`)]),
    ...s.jobs.map((j) => `Job ${j.type}`),
    ...s.tables.map((t) => `Table ${t.name}`),
    ...s.adrs.map((a) => `ADR ${a.number} ${a.title}`),
  ]);
}

/** Ids the flows and connections may name: Docker services and volumes, and the notes' own nodes. */
export const nodeIds = (s: Snapshot) =>
  new Set([
    ...s.scan.compose.services.map((x) => x.name),
    ...s.scan.compose.volumes,
    ...s.notes.nodes.map((n) => n.id),
  ]);

/** Compares with the snapshot before, and checks the notes against the code. */
export function compare(previous: Scan | null, next: Snapshot, root: string): Changes {
  const now = inventory(next.scan);
  const before = previous ? inventory(previous) : new Set<string>();
  const warnings: string[] = [];
  const { scan: s, notes: n } = next;
  const ids = nodeIds(next);
  const paths = [
    ...n.nodes,
    ...n.ai,
    ...n.storage,
    ...n.frontend,
    ...n.backend,
    ...n.flows,
    ...n.debt,
    ...Object.values(n.services),
  ].flatMap((x) => x.paths ?? []);
  for (const p of new Set(paths)) {
    const clean = p.replace(/[#:].*$/, "").trim();
    if (clean && !existsSync(join(root, clean))) warnings.push(`The notes point at ${clean}, which doesn't exist`);
  }
  for (const x of s.compose.services)
    if (!n.services[x.name]) warnings.push(`Docker service “${x.name}” has no description in the notes`);
  for (const x of s.workspaces)
    if (!n.workspaces[x.name]) warnings.push(`Workspace “${x.name}” has no description in the notes`);
  for (const x of s.apiModules)
    if (!n.apiModules[x.name]) warnings.push(`API module “${x.name}” has no description in the notes`);
  for (const file of new Set(s.tables.map((t) => t.file.split("/").pop() ?? "")))
    if (!n.tableGroups[file]) warnings.push(`Schema file “${file}” has no description in the notes`);
  for (const f of n.flows)
    for (const step of f.steps)
      for (const id of [step.from, step.to])
        if (!ids.has(id)) warnings.push(`Flow “${f.name}” names “${id}”, which isn't a service or node`);
  for (const c of n.connections)
    for (const id of [c.from, c.to])
      if (!ids.has(id)) warnings.push(`A connection names “${id}”, which isn't a service or node`);
  return {
    previousAt: previous?.scannedAt ?? null,
    added: previous ? [...now].filter((x) => !before.has(x)) : [],
    removed: previous ? [...before].filter((x) => !now.has(x)) : [],
    warnings: [...new Set(warnings)],
  };
}
