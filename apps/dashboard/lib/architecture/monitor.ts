import "server-only";
import { DictionaryOverviewDocument } from "@english/graphql";
import { sql } from "drizzle-orm";
import { editorQuery } from "../api";
import { db } from "../db";
import { serverEnv } from "../env";
import type { Monitor } from "./types";

/**
 * Live checks for the Control Center (🟢 Live), measured on request from inside the dashboard. Only statuses,
 * timings and counts leave this file: never addresses with credentials, keys or full error texts.
 */

const TIMEOUT_MS = 2000;

async function probe(url: string): Promise<{ ok: boolean; ms: number | null; detail: string }> {
  const started = Date.now();
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
    return { ok: res.ok, ms: Date.now() - started, detail: `HTTP ${res.status}` };
  } catch (error) {
    const timeout = error instanceof Error && error.name === "TimeoutError";
    return { ok: false, ms: null, detail: timeout ? "no answer within 2 s" : "not reachable" };
  }
}

/** The first line of a job error, with anything that looks like a key or token hidden. */
export const redact = (text: string | null) =>
  text
    ?.split("\n")[0]
    ?.replace(/(bearer|token|key|secret|password|authorization)[=: ]+\S+/gi, "$1 [hidden]")
    .replace(/[a-z]+:\/\/[^\s/@]+@/gi, "[hidden]@")
    .slice(0, 160) ?? null;

const rows = async <T>(query: ReturnType<typeof sql>) => (await db().execute(query)) as unknown as T[];

export async function monitor(siteId: string): Promise<Monitor> {
  const api = new URL("/health/ready", serverEnv().GRAPHQL_API_URL).toString();
  const website = `${process.env["ARCH_WEBSITE_INTERNAL_URL"] ?? "http://website:3400"}/api/health/ready`;
  const llm = process.env["ARCH_LLM_HEALTH_URL"] ?? "http://host.docker.internal:8400/health";

  const dbStarted = Date.now();
  const [apiCheck, websiteCheck, llmCheck, size, connections, tables, jobs, recent, media, credits] = await Promise.all(
    [
      probe(api),
      probe(website),
      probe(llm),
      rows<{ bytes: string }>(sql`select pg_database_size(current_database())::text as bytes`),
      rows<{ n: number }>(sql`select count(*)::int as n from pg_stat_activity where datname = current_database()`),
      rows<{ name: string; bytes: string; rows: string }>(sql`
      select c.relname as name, pg_total_relation_size(c.oid)::text as bytes, greatest(c.reltuples, 0)::bigint::text as rows
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
      order by pg_total_relation_size(c.oid) desc limit 12`),
      rows<{ status: string; count: number }>(
        sql`select status::text, count(*)::int as count from jobs group by status order by status`
      ),
      rows<{ type: string; status: string; updated_at: Date; last_error: string | null }>(
        sql`select type, status::text, updated_at, last_error from jobs order by updated_at desc limit 8`
      ),
      rows<{ kind: string; files: number; bytes: string }>(sql`
      select case when object_key like '%/words/%' then 'Word sounds' when object_key like '%/audio/%' then 'Voice-overs'
                  else 'Other' end as kind, count(*)::int as files, coalesce(sum(bytes), 0)::text as bytes
      from media_assets group by 1 order by 1`),
      editorQuery(DictionaryOverviewDocument, { siteId })
        .then((r) => r.dictionaryOverview)
        .catch(() => null),
    ]
  );
  const dbMs = Date.now() - dbStarted;

  // The worker has no address of its own: judge it by the queue. Waiting jobs and nothing running = it's down.
  const lastJob = recent[0]?.updated_at ? new Date(recent[0].updated_at) : null;
  const queued = jobs.find((j) => j.status === "QUEUED")?.count ?? 0;
  const running = jobs.find((j) => j.status === "RUNNING")?.count ?? 0;
  const [oldestQueued] = await rows<{ age: number | null }>(
    sql`select extract(epoch from now() - min(available_at))::int as age from jobs where status = 'QUEUED' and available_at <= now()`
  );
  const stuck = queued > 0 && running === 0 && (oldestQueued?.age ?? 0) > 120;
  const recentWork = lastJob && Date.now() - lastJob.getTime() < 10 * 60_000;

  return {
    checkedAt: new Date().toISOString(),
    services: [
      {
        id: "api",
        name: "API",
        status: apiCheck.ok ? "up" : "down",
        detail: `/health/ready · ${apiCheck.detail}`,
        latencyMs: apiCheck.ms,
      },
      {
        id: "website",
        name: "Website",
        status: websiteCheck.ok ? "up" : "down",
        detail: `/api/health/ready · ${websiteCheck.detail}`,
        latencyMs: websiteCheck.ms,
      },
      { id: "dashboard", name: "CMS (this app)", status: "up", detail: "answering this page", latencyMs: 0 },
      {
        id: "postgres",
        name: "PostgreSQL",
        status: "up",
        detail: `${connections[0]?.n ?? 0} connections`,
        latencyMs: dbMs,
      },
      {
        id: "worker",
        name: "Worker",
        status: stuck ? "down" : recentWork || running > 0 ? "up" : "unknown",
        detail: stuck
          ? `${queued} job(s) waiting over 2 minutes, none running`
          : running > 0
            ? `${running} job(s) running`
            : recentWork
              ? "worked in the last 10 minutes"
              : "idle: no job in the last 10 minutes (it has no health address)",
        latencyMs: null,
      },
      {
        id: "llama",
        name: "Local AI (llama-server)",
        status: llmCheck.ok ? "up" : "down",
        detail: `port 8400 · ${llmCheck.detail}`,
        latencyMs: llmCheck.ms,
      },
    ],
    database: {
      sizeBytes: Number(size[0]?.bytes ?? 0),
      connections: connections[0]?.n ?? 0,
      tables: tables.map((t) => ({ name: t.name, bytes: Number(t.bytes), rows: Number(t.rows) })),
    },
    jobs,
    recentJobs: recent.map((j) => ({
      type: j.type,
      status: j.status,
      updatedAt: new Date(j.updated_at).toISOString(),
      error: redact(j.last_error),
    })),
    lastJobAt: lastJob?.toISOString() ?? null,
    media: media.map((m) => ({ kind: m.kind, files: m.files, bytes: Number(m.bytes) })),
    credits: credits
      ? {
          used: credits.charactersUsed ?? null,
          limit: credits.charactersLimit ?? null,
          warning: Boolean(credits.warning),
          paused: Boolean(credits.paused),
        }
      : null,
  };
}
