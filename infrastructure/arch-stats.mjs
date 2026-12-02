#!/usr/bin/env node
// `pnpm arch:stats`: records Docker's own figures for the Architecture Control Center (ADR 0025): CPU, memory,
// network and disk per container, image and volume sizes. Runs on this Mac, so the CMS never needs access to Docker.
// Saves names and numbers only (no environment, no secrets) into architecture_state.stats.
import { execFileSync } from "node:child_process";

const compose = ["compose", "-f", "infrastructure/docker-compose.yml", "--env-file", ".env"];
const docker = (args) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
/** Docker prints JSON either as one array or one object per line. */
const jsonLines = (text) => {
  const t = text.trim();
  if (!t) return [];
  if (t.startsWith("[")) return JSON.parse(t);
  return t.split("\n").map((l) => JSON.parse(l));
};

const ps = jsonLines(docker([...compose, "ps", "-a", "--format", "json"]));
const project = ps[0]?.Project ?? "english-skills";
const live = ps.filter((c) => c.State === "running").map((c) => c.Name);
const stats = live.length ? jsonLines(docker(["stats", "--no-stream", "--format", "{{json .}}", ...live])) : [];

const containers = ps.map((c) => {
  const s = stats.find((x) => x.Name === c.Name);
  return {
    name: c.Name,
    service: c.Service,
    state: c.State,
    cpu: s?.CPUPerc ?? "—",
    memory: s?.MemUsage ?? "—",
    memoryPercent: s?.MemPerc ?? "—",
    net: s?.NetIO ?? "—",
    block: s?.BlockIO ?? "—",
  };
});

const seen = new Set();
const images = jsonLines(docker([...compose, "images", "--format", "json"]))
  .map((i) => ({
    repository: i.Repository,
    tag: i.Tag,
    size: typeof i.Size === "number" ? `${(i.Size / 1e6).toFixed(0)} MB` : String(i.Size),
  }))
  .filter((i) => {
    if (!i.repository) return false;
    const key = `${i.repository}:${i.tag}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

const df = jsonLines(docker(["system", "df", "-v", "--format", "{{json .}}"]))[0] ?? {};
const volumes = (df.Volumes ?? [])
  .filter((v) => String(v.Name).startsWith(`${project}_`))
  .map((v) => ({ name: v.Name, size: v.Size }));

const payload = JSON.stringify({ containers, images, volumes });
const tag = "$stats$";
if (payload.includes(tag)) throw new Error("unexpected text in Docker's output");
const sql = `insert into architecture_state (id, stats, stats_at) values ('main', ${tag}${payload}${tag}::jsonb, now())
on conflict (id) do update set stats = excluded.stats, stats_at = now();`;
// The database the apps use: APP_DB when set (pnpm e2e:stack), otherwise the CMS's own.
const psql = 'psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" -d "${1:-$POSTGRES_DB}"';
execFileSync("docker", [...compose, "exec", "-T", "postgres", "sh", "-c", psql, "sh", process.env.APP_DB ?? ""], {
  input: sql,
  stdio: ["pipe", "inherit", "inherit"],
});
console.log(`recorded ${containers.length} containers, ${images.length} images, ${volumes.length} volumes`);
