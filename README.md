# English Skills Platform

An SEO-friendly platform for learning English through Reading, Listening and Vocabulary. Working name: the site doesn't have a name yet.

- **[AGENTS.md](AGENTS.md)**: the architecture guide, and the source of truth for anyone building this.
- **[docs/ROADMAP.md](docs/ROADMAP.md)**: the build phases and their acceptance checks.
- **[docs/adr/](docs/adr/)**: decision records.

Status: **Phase 2** (reading slice) and the learner's vocabulary flow ([ADR 0004](docs/adr/0004-learner-vocabulary-flow.md)).

- **Editors** prepare words and structures in the word bank, then write and publish reading lessons.
- **Learners** read, choose words and structures to learn, study them highlighted in the text, and keep them in My words.

## What's here

| Path                     | What it is                                                                         | Local port       |
| ------------------------ | ---------------------------------------------------------------------------------- | ---------------- |
| `apps/website`           | Public learning site (Next.js)                                                     | 3400             |
| `apps/dashboard`         | Editorial dashboard (Next.js)                                                      | 3401             |
| `apps/api`               | GraphQL API (GraphQL Yoga): the only place with business rules and database writes | 4400             |
| `packages/database`      | Drizzle schema, migrations, connection                                             |                  |
| `packages/graphql`       | GraphQL schema (`schema/*.graphql`) and generated types                            |                  |
| `packages/ui`            | Shared React components                                                            |                  |
| `packages/config`        | Shared TypeScript config and environment validation                                |                  |
| `services/python-engine` | Python background worker (talks only to the API), and the Writing check service    | 8500 (in Docker) |
| `infrastructure/`        | Docker Compose and Dockerfiles                                                     | Postgres on 5434 |

The ports avoid the ones other local projects already use (3000, 3100, 3300, 8008, 8100, 8200).

## Prerequisites

- Node.js 22.15 or newer, and pnpm 10 (`corepack enable` sets up the pinned pnpm version).
- [uv](https://docs.astral.sh/uv/) for the Python worker.
- A Docker engine, to run everything together. This Mac uses [Colima](https://github.com/abiosoft/colima) (`colima start`); Docker Desktop also works.

## Start everything with Docker

Step by step for this Mac, AI models included: [docs/start-local.md](docs/start-local.md). The local AI models run outside Docker: `pnpm ai` starts them, and the dashboard's **Local AI models** page switches them ([ADR 0043](docs/adr/0043-local-ai-switcher.md)).

```sh
cp .env.example .env      # then change POSTGRES_PASSWORD
pnpm docker:up            # builds the images and waits until every service is healthy
pnpm docker:ps            # status and health of each service
pnpm docker:down          # stop (the database volume is kept)
```

Set up the site (its topics and exam labels; no sample lessons), and invite yourself to the dashboard:

```sh
pnpm docker:seed                                   # safe to run again
pnpm docker:invite --email you@example.com --role OWNER
```

On this computer (`APP_ENV=development`), the sign-in page also shows **Development sign-in**: one click for any invited account, no password. It never appears on a live site.

To sign in at <http://localhost:3401> without it, enter that address. In development (`APP_ENV=development`), the sign-in link is written to `.dev-mailbox/sign-in-links.jsonl` instead of being emailed. Open the newest link in that file.

After that first sign-in, open **Account** (your email at the top right) and set a password. From then on, sign in with your email and password.

To also offer **Continue with Google**, follow [docs/google-sign-in.md](docs/google-sign-in.md).

Voice-overs: put an ElevenLabs key in `.env` as `ELEVENLABS_API_KEY`. Each voice-over then uses about one character of your monthly ElevenLabs allowance per character of text, and the editor shows the cost before anything is made. Without a key, four silent test voices are offered instead, at no cost. Audio files are kept in the `media` Docker volume. See [ADR 0005](docs/adr/0005-voice-overs.md).

Disk space: `pnpm docker:up` keeps Docker's build cache under 8 GB. If the Docker VM's disk file on your Mac grows anyway, `pnpm docker:trim` gives its unused space back to macOS; nothing is deleted.

Architecture Control Center (owners, in the dashboard at <http://localhost:3401/architecture>): **SYNC UP** scans the project (read-only, approved folders only) and redraws every diagram; describe new parts in `docs/architecture/control-center.yaml`. For per-container CPU, memory and disk, run `pnpm arch:stats`. See [ADR 0025](docs/adr/0025-architecture-control-center.md).

Then check:

- the website at <http://localhost:3400>;
- the dashboard at <http://localhost:3401>;
- the API's readiness at <http://localhost:4400/health/ready>;
- a lesson, by posting `{ publishedResources(first: 5) { nodes { slug title } } }` to <http://localhost:4400/graphql>.

## Develop without Docker

```sh
pnpm install
cp .env.example .env
pnpm dev                  # website, dashboard and API, reloading on change
```

The API needs a running PostgreSQL at `DATABASE_URL` (Docker's is on port 5434). Without one it still starts, but `/health/ready` answers 503.

```sh
pnpm db:migrate           # apply migrations to DATABASE_URL
pnpm db:seed              # the SEED_SITE_DOMAIN site (add --samples for sample words and lessons)
```

To run the worker:

```sh
cd services/python-engine
uv sync --locked
GRAPHQL_API_URL=http://localhost:4400 uv run content-engine-worker
```

The Writing check (ADR 0026) is its own small service from the same code. Point the API at it with
`WRITING_SERVICE_URL=http://localhost:8500`; `WRITING_PROVIDER=fake` gives fixed answers without the language model:

```sh
LLM_BASE_URL=http://localhost:8400/v1 uv run content-engine-writing
```

The writing bank (ADR 0027) is made by the worker, not this service: owners and admins open **Writing Bank** in the
dashboard, ask the local AI for questions, approve them, then add hints and sample answers. Learners get approved
questions first; a level with none falls back to a live question from the Writing check service.

## Checks

```sh
pnpm check                # format, lint, type checks and tests (TypeScript)
pnpm build                # production builds of the API, website and dashboard
pnpm e2e:stack            # the test stack: its own database (english_e2e), free silent voices: run before pnpm e2e
pnpm e2e                  # browser tests against the test stack; their lessons never reach your CMS
pnpm docker:up            # afterwards: back to your own database and real voices
pnpm codegen              # regenerate GraphQL types after editing packages/graphql/schema
pnpm --filter @english/database db:generate --name=<change>   # a migration after editing the Drizzle schema

cd services/python-engine
uv run ruff check . && uv run ruff format --check . && uv run mypy src tests && uv run pytest
```

Database tests need `TEST_DATABASE_URL` (in `.env`): a server where they create and drop throwaway `test_*` databases. Never point it at production.

CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs all of these on every push. It also starts the full Docker Compose stack and checks every health endpoint.

## Health checks

| Service            | Liveness (process is up)                                          | Readiness (can do real work)                    |
| ------------------ | ----------------------------------------------------------------- | ----------------------------------------------- |
| API                | `GET /health/live`                                                | `GET /health/ready`: the database answers       |
| Website, dashboard | `GET /api/health/live`                                            | `GET /api/health/ready`: the API is ready       |
| Worker             | heartbeat file, checked by `python -m content_engine.healthcheck` | logs `api status` when the API's status changes |

Health answers say only "up" or "down". They never include hostnames, versions or error details.

## Rules

- Work happens on `feature/…` or `fix/…` branches. Merges to `main` happen only on approval.
- Secrets go only in `.env`, which git ignores, or in the host's secret settings. `.env.example` holds placeholders only.
- Generated files (`**/generated/**`) are never edited by hand. Run `pnpm codegen` instead.
