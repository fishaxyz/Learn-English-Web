/**
 * The Architecture Control Center's snapshot (ADR 0025): what SYNC UP scanned from the project (🔵 Scanned) and the
 * written notes it read from docs/architecture/control-center.yaml (✍️ Written). Names, paths, ports and counts only:
 * never secrets, environment values, emails or connection addresses.
 */

export type Workspace = {
  name: string;
  path: string;
  kind: "app" | "package" | "service";
  dependencies: { name: string; version: string }[];
};

export type ComposeService = {
  name: string;
  /** Built from a Dockerfile in the repo, or an image from a registry. */
  build: string | null;
  image: string | null;
  /** Published ports, as host:container (always 127.0.0.1 here). */
  ports: string[];
  volumes: { source: string; target: string; named: boolean }[];
  dependsOn: { service: string; condition: string }[];
  /** Environment variable names only: their values are never read. */
  envKeys: string[];
  healthcheck: boolean;
  command: string | null;
  extraHosts: string[];
};

export type Route = { app: "website" | "dashboard"; path: string; file: string; kind: "page" | "route" | "layout" };

export type ApiModule = { name: string; path: string; files: string[] };

export type GraphqlFile = { file: string; queries: string[]; mutations: string[]; types: string[] };

export type JobType = { type: string; handler: string | null };

export type Table = {
  name: string;
  /** The schema file that declares it (packages/database/src/schema/…). */
  file: string;
  columns: string[];
  references: { column: string; table: string }[];
};

export type TreeNode = { name: string; path: string; files: number; children: TreeNode[] };

export type Adr = { number: string; title: string; status: string; file: string };

export type Component = { app: "website" | "dashboard" | "ui"; name: string; file: string; client: boolean };

export type Scan = {
  scannedAt: string;
  workspaces: Workspace[];
  compose: { project: string; services: ComposeService[]; volumes: string[] };
  routes: Route[];
  components: Component[];
  apiModules: ApiModule[];
  graphql: GraphqlFile[];
  jobs: JobType[];
  tables: Table[];
  migrations: { count: number; latest: string };
  adrs: Adr[];
  tree: TreeNode[];
  /** Which local storage keys the website keeps in the learner's browser. */
  browserKeys: { key: string; file: string }[];
};

/** A file the notes point at: checked on every sync. */
export type Paths = string[];

export type NoteItem = {
  id: string;
  name: string;
  description: string;
  paths?: Paths;
  status?: "built" | "partial" | "off" | "planned" | "proposed";
  details?: Record<string, string>;
};

export type FlowStep = { from: string; to: string; label: string };
export type Flow = {
  id: string;
  name: string;
  /** Badge letter for its steps (R1, R2…). */
  badge: string;
  color: string;
  status: "built" | "partial" | "planned";
  summary: string;
  steps: FlowStep[];
  paths?: Paths;
};

export type Connection = { from: string; to: string; label: string; protocol: string };

export type DebtItem = {
  id: string;
  severity: "high" | "medium" | "low";
  kind: string;
  title: string;
  detail: string;
  fix: string;
  paths?: Paths;
  status?: "open" | "fixed";
};

export type RoadmapItem = {
  name: string;
  status: "built" | "partial" | "off" | "planned" | "proposed";
  adr?: string;
  note?: string;
};

/** The written layer (docs/architecture/control-center.yaml). */
export type Notes = {
  /** Things outside the Docker stack: this Mac, outside services, the browser. */
  nodes: (NoteItem & { boundary: "host" | "outside" | "browser"; kind: NodeKind })[];
  services: Record<string, { description: string; kind: NodeKind; paths?: Paths }>;
  workspaces: Record<string, string>;
  apiModules: Record<string, string>;
  tableGroups: Record<string, string>;
  connections: Connection[];
  flows: Flow[];
  ai: NoteItem[];
  storage: NoteItem[];
  frontend: NoteItem[];
  backend: NoteItem[];
  debt: DebtItem[];
  roadmap: RoadmapItem[];
};

export type NodeKind = "store" | "job" | "api" | "entry" | "external" | "platform";

/** What the latest sync found different, and what the notes are missing. */
export type Changes = {
  previousAt: string | null;
  added: string[];
  removed: string[];
  /** Notes that point at files that no longer exist, or things the notes don't describe yet. */
  warnings: string[];
};

export type Snapshot = { scan: Scan; notes: Notes };

/** Docker's own figures, recorded on the host by `pnpm arch:stats`. */
export type DockerStats = {
  containers: {
    name: string;
    service: string;
    cpu: string;
    memory: string;
    memoryPercent: string;
    net: string;
    block: string;
    state: string;
  }[];
  images: { repository: string; tag: string; size: string }[];
  volumes: { name: string; size: string }[];
};

/** Live checks, measured when the page asks (🟢 Live). */
export type Monitor = {
  checkedAt: string;
  services: { id: string; name: string; status: "up" | "down" | "unknown"; detail: string; latencyMs: number | null }[];
  database: { sizeBytes: number; connections: number; tables: { name: string; bytes: number; rows: number }[] };
  jobs: { status: string; count: number }[];
  recentJobs: { type: string; status: string; updatedAt: string; error: string | null }[];
  lastJobAt: string | null;
  media: { kind: string; files: number; bytes: number }[];
  credits: { used: number | null; limit: number | null; warning: boolean; paused: boolean } | null;
};
