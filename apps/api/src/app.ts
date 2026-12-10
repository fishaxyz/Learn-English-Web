import { randomUUID, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
// Only the schema text: the API doesn't need the clients' typed documents or urql.
import { typeDefs } from "@english/graphql/typedefs";
import { createSchema, createYoga, maskError } from "graphql-yoga";
import { resolveActor, type Actor } from "./auth/actor";
import type { ApiDependencies, GraphQLContext } from "./context";
import { AppError, isClientSafe } from "./errors";
import { createLoaders } from "./graphql/loaders";
import { LIMITS, useLimits } from "./graphql/limits";
import type { SiteModel } from "./models";
import { clientOf } from "./modules/rate-limit";
import { siteByDomain, siteDomainOf } from "./modules/sites";
import { createWorkerRest } from "./modules/jobs/rest";
import { createWritingService } from "./modules/writing/service";
import { createLocalAiService } from "./modules/local-ai/service";
import { resolvers } from "./resolvers/index";

export type AppOptions = {
  corsOrigins: string[];
  /** Shows GraphiQL at /graphql in a browser. Development only. */
  graphiql: boolean;
  production: boolean;
};

export const LIVE_PATH = "/health/live";
export const READY_PATH = "/health/ready";

function isWorkerToken(given: string | null, expected: string | undefined): boolean {
  if (!given || !expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Caches an async value for the lifetime of one request. */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let value: Promise<T> | undefined;
  return () => (value ??= load());
}

export function createApp(deps: ApiDependencies, options: AppOptions) {
  const workerRest = deps.workerRest ?? createWorkerRest();
  const yoga = createYoga({
    schema: createSchema<GraphQLContext>({ typeDefs, resolvers }),
    graphqlEndpoint: "/graphql",
    // Liveness: the process is up and serving. Says nothing about the database.
    healthCheckEndpoint: LIVE_PATH,
    graphiql: options.graphiql,
    landingPage: false,
    // Our own errors (NOT_FOUND, FORBIDDEN...) reach clients as they are; anything unexpected only as
    // "Unexpected error.", with the details kept in the logs.
    maskedErrors: {
      maskError: (error, message, isDev) => (isClientSafe(error) ? (error as Error) : maskError(error, message, isDev)),
    },
    // No batching: one operation per request keeps the limits meaningful.
    batching: false,
    cors: options.corsOrigins.length
      ? { origin: options.corsOrigins, credentials: false, methods: ["GET", "POST"] }
      : false,
    logging: deps.log,
    plugins: [useLimits({ production: options.production })],
    context: (initial): GraphQLContext => {
      const { request } = initial;
      const domain = siteDomainOf(request.headers.get("x-site-domain"), deps.defaultSiteDomain);
      const remote = (initial as { req?: IncomingMessage }).req?.socket.remoteAddress;
      const client = clientOf(request.headers.get("x-forwarded-for"), remote, deps.trustProxy);
      return {
        db: deps.db,
        log: deps.log,
        requestId: request.headers.get("x-request-id") ?? randomUUID(),
        databaseReady: deps.ping,
        site: once(async (): Promise<SiteModel> => {
          const site = await siteByDomain(deps.db, domain);
          if (!site) throw new AppError("NOT_FOUND", "Unknown site");
          return site;
        }),
        actor: once((): Promise<Actor | null> => resolveActor(deps.db, request.headers.get("authorization"))),
        loaders: createLoaders(deps.db),
        limit: (name) => deps.rateLimiter.hit(name, client),
        revalidator: deps.revalidator,
        storage: deps.storage,
        publicBaseUrl: (deps.publicBaseUrl ?? "").replace(/\/$/, ""),
        voices: deps.voices,
        isWorker: isWorkerToken(request.headers.get("x-worker-token"), deps.workerToken),
        requiredParts: deps.requiredParts ?? [],
        writing: deps.writing ?? createWritingService(undefined),
        workerRest,
        localAi: deps.localAi ?? createLocalAiService(undefined, undefined),
      };
    },
  });

  /** Readiness: the API can do real work, so the database must answer. */
  async function ready(res: ServerResponse) {
    const database = await deps.ping();
    res.writeHead(database ? 200 : 503, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify({ status: database ? "ok" : "unavailable", database: database ? "ok" : "down" }));
  }

  function reject(res: ServerResponse, status: number, message: string) {
    res.writeHead(status, { "content-type": "application/json", connection: "close" });
    res.end(JSON.stringify({ errors: [{ message, extensions: { code: "VALIDATION_ERROR" } }] }));
  }

  const handler = (req: IncomingMessage, res: ServerResponse) => {
    const path = (req.url ?? "/").split("?")[0];
    if (path === READY_PATH && (req.method === "GET" || req.method === "HEAD")) return void ready(res);
    if (path?.startsWith("/media/") && deps.mediaHandler?.(req, res)) return;
    if (path?.startsWith("/downloads/") && deps.downloadHandler?.(req, res)) return;
    if ((req.url ?? "").length > 10_000) return reject(res, 414, "The request URL is too long");
    if (req.method === "POST") {
      // Bodies must declare their size, and stay under the limit (AGENTS.md §6).
      const length = Number(req.headers["content-length"]);
      if (!Number.isFinite(length)) return reject(res, 411, "Content-Length is required");
      const token = req.headers["x-worker-token"];
      const worker = typeof token === "string" && isWorkerToken(token, deps.workerToken);
      if (length > (worker ? LIMITS.workerBodyBytes : LIMITS.bodyBytes)) {
        return reject(res, 413, "The request body is too large");
      }
    }
    return yoga(req, res);
  };

  return { yoga, handler };
}
