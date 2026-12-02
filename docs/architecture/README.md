# Learn-English-Web architecture

> Generated from `explorer/data.js` on 2026-12-02, from branch `feature/chunk-links` at `007ec46` (2026-11-30).
> Open the interactive version: [`explorer/index.html`](explorer/index.html) (zoom, pan, fullscreen, SVG export, current vs proposed).
> Edit `explorer/data.js`, then regenerate this file, so the two never disagree.

**Delivery status:** `main` holds only `24fd917 (init project infrastructure)`. The code described here is 104 commits ahead, on a stack of feature branches (55 local branches).

## Contents

- [System context](#system-context)
- [Docker infrastructure](#docker-infrastructure)
- [Monorepo structure](#monorepo-structure)
- [API modules](#api-modules)
- [Learner reads a lesson](#learner-reads-a-lesson)
- [Editor sign-in and API calls](#editor-sign-in-and-api-calls)
- [Job queue lifecycle](#job-queue-lifecycle)
- [Worker job types](#worker-job-types)
- [Publishing and the dictionary](#publishing-and-the-dictionary)
- [Lesson preparation pipeline](#lesson-preparation-pipeline)
- [ER: content and identity](#er-content-and-identity)
- [ER: language features](#er-language-features)
- [Proposed: Proposed production deployment](#proposed-proposed-production-deployment)
- [Proposed: Proposed environments and delivery](#proposed-proposed-environments-and-delivery)
- [Proposed: Proposed learner accounts (Phase 5)](#proposed-proposed-learner-accounts-phase-5)
- [Technology stack](#technology-stack)
- [Module responsibilities](#module-responsibilities)
- [Database tables](#database-tables)
- [Feature status](#feature-status)
- [Technical debt and risks](#technical-debt-and-risks)
- [Recommendations](#recommendations)

## Current architecture

### System context

Who uses the system and which outside services it talks to. Learners read on the website; editors prepare lessons in the dashboard; one GraphQL API owns all business rules and data; a Python worker runs slow jobs.

```mermaid
flowchart LR
  learner(["Learner<br/>(browser)"])
  editor(["Editor / Owner<br/>(browser)"])
  subgraph host["Your computer (Docker via Colima)"]
    website["Website<br/>Next.js :3400"]
    dashboard["Dashboard<br/>Next.js :3401"]
    api["GraphQL API<br/>Yoga + Drizzle :4400"]
    worker["Python worker<br/>content_engine"]
    db[("PostgreSQL 17<br/>:5434 on host")]
    media[("media volume<br/>/data/media")]
  end
  llm["Local LLM<br/>llama-server Qwen3-14B :8400<br/>(on the host, started by hand)"]
  eleven["ElevenLabs API<br/>text-to-speech"]
  google["Google OAuth<br/>(optional)"]
  smtp["SMTP<br/>(dev: .dev-mailbox file)"]
  kaikki["kaikki.org Wiktionary dump<br/>+ ipa-dict (one-off import)"]

  learner --> website
  editor --> dashboard
  website -- "GraphQL (public)" --> api
  dashboard -- "GraphQL + Bearer session" --> api
  dashboard -- "Auth.js sessions" --> db
  dashboard --> google
  dashboard --> smtp
  api --> db
  api --> media
  api -- "revalidate tags" --> website
  worker -- "claimJob / completeJob" --> api
  worker -- "upload audio (signed URL)" --> api
  worker --> llm
  worker --> eleven
  kaikki -. "pnpm docker:dictionary-import" .-> api
```

Sources: `infrastructure/docker-compose.yml`, `apps/api/src/server.ts`, `services/python-engine/src/content_engine/worker.py`, `AGENTS.md`

### Docker infrastructure

Compose project 'english-skills': six services, two named volumes. All ports bind to 127.0.0.1. migrate runs Drizzle migrations once and must succeed before the API starts. The worker reaches the host's LLM through host.docker.internal.

```mermaid
flowchart TB
  subgraph compose["docker compose project: english-skills"]
    pg[("postgres<br/>postgres:17-alpine<br/>127.0.0.1:5434 → 5432")]
    migrate["migrate<br/>api image · node dist/migrate.js<br/>runs once"]
    api["api<br/>node:22-alpine · 127.0.0.1:4400"]
    website["website<br/>node:22-alpine (next standalone)<br/>127.0.0.1:3400"]
    dashboard["dashboard<br/>node:22-alpine (next standalone)<br/>127.0.0.1:3401"]
    worker["worker<br/>python:3.14-slim · uv · spaCy"]
    v1[("volume: pgdata")]
    v2[("volume: media")]
    mbox[/"bind: ../.dev-mailbox → /mailbox"/]
  end
  hostllm["host: llama-server :8400"]

  pg --- v1
  migrate -- "depends_on: healthy" --> pg
  api -- "depends_on: completed" --> migrate
  api --- v2
  website -- "depends_on: healthy" --> api
  dashboard -- "depends_on: healthy" --> api
  dashboard --- mbox
  worker -- "depends_on: healthy" --> api
  worker -. "LLM_BASE_URL<br/>host.docker.internal:8400/v1" .-> hostllm
  dashboard -. "DATABASE_URL (Auth.js)" .-> pg
  api -. "DATABASE_URL" .-> pg
```

Sources: `infrastructure/docker-compose.yml`, `infrastructure/docker/api.Dockerfile`, `infrastructure/docker/next.Dockerfile`, `services/python-engine/Dockerfile`, `package.json (docker:* scripts)`

### Monorepo structure

pnpm workspace: three apps, four shared packages, one Python service. Arrows show workspace dependencies (package.json 'workspace:*').

```mermaid
flowchart LR
  subgraph apps["apps/"]
    web["website<br/>Next.js 16 · React 19"]
    dash["dashboard<br/>Next.js 16 · Auth.js · Tiptap"]
    api["api<br/>GraphQL Yoga 6 · esbuild bundle"]
  end
  subgraph packages["packages/"]
    cfg["@english/config<br/>env, title-case, tsconfig"]
    gql["@english/graphql<br/>schema/*.graphql · operations · codegen"]
    ui["@english/ui<br/>LessonLayout, RichTextRenderer,<br/>Exercises, Analysis, theme.css"]
    db["@english/database<br/>Drizzle schema + migrations"]
  end
  subgraph services["services/"]
    py["python-engine<br/>content_engine (uv, Python ≥3.13)"]
  end
  e2e["e2e/ (Playwright)"]

  web --> cfg & gql & ui
  dash --> cfg & gql & ui & db
  api --> cfg & gql & db
  ui --> gql
  py -. "GraphQL over HTTP" .-> api
  e2e -. "drives running stack" .-> web & dash
```

Sources: `pnpm-workspace.yaml`, `apps/*/package.json`, `packages/*/package.json`, `services/python-engine/pyproject.toml`

### API modules

apps/api/src: resolvers are thin (authorize, validate, call a module); modules own transactions and rules. HTTP routes outside GraphQL serve media, downloads and health.

```mermaid
flowchart TB
  http["HTTP server (app.ts)<br/>body limit 100 KB · worker 2 MB"]
  http --> yoga["GraphQL Yoga<br/>depth 10 · aliases 20"]
  http --> mediaH["/media/* (signed links)"]
  http --> dl["/downloads/rev/file.pdf|docx"]
  http --> health["/health · /ready"]
  yoga --> R["resolvers/<br/>resources · assessment · audio · dictionary<br/>lexicon · identity · health · scalars"]
  R --> resources["modules/resources<br/>editorial drafts, publish, public queries"]
  R --> assessment["modules/assessment<br/>exercise sets, grading, AI question drafts"]
  R --> audio["modules/audio + tts<br/>voice-overs, timings, job uploads"]
  R --> translations["modules/translations<br/>service · chunks · chunk-links"]
  R --> analysis["modules/analysis<br/>Analysis Mode drafts + approval"]
  R --> lexical["modules/lexical-items<br/>vocabulary sheet parser"]
  R --> lexicon["modules/lexicon<br/>word bank, suggestions"]
  R --> dictionary["modules/dictionary<br/>reference import, entries, voicing, search"]
  R --> jobs["modules/jobs<br/>enqueue, claim SKIP LOCKED, leases"]
  dl --> downloads["modules/downloads<br/>document → pdfkit / docx"]
  mediaH --> media["modules/media<br/>local storage driver"]
  resources --> revalidate["modules/revalidate<br/>POST website /api/revalidate"]
  R --> rl["rate-limit.ts (in memory)"]
  R --> audit["audit.ts"]
```

Sources: `apps/api/src/app.ts`, `apps/api/src/resolvers/`, `apps/api/src/modules/`, `apps/api/src/graphql/limits.ts`

### Learner reads a lesson

Public pages are Server Components. Queries are cached by tag and refreshed when a lesson is published. Interactive parts (player, highlights, Analysis Mode, chunk links) are client islands; audio and files come straight from the API.

```mermaid
sequenceDiagram
  autonumber
  actor L as Learner
  participant W as Website (Next.js server)
  participant A as API (GraphQL)
  participant P as PostgreSQL
  participant M as /media + /downloads
  L->>W: GET /reading/the-vanishing-dark
  W->>A: ReadingLesson query (cache tags: resources, lesson)
  A->>P: published revision only + translations, analysis,<br/>chunk links, lexical items, audio tracks
  P-->>A: rows
  A-->>W: lesson JSON (signed media URLs)
  W-->>L: HTML + client islands
  L->>M: play voice-over (HTTP Range)
  L->>M: download PDF/Word (made on request, cached 60)
  Note over L,W: Analysis colours, chunk links and read-along use the<br/>CSS Highlight API: no re-render of the text
```

Sources: `apps/website/app/reading/[slug]/page.tsx`, `apps/website/lib/api.ts`, `apps/website/components/reading-experience.tsx`, `apps/api/src/modules/resources/public.ts`, `apps/api/src/modules/media/storage.ts`

### Editor sign-in and API calls

Invite-only. Auth.js v5 in the dashboard writes sessions to PostgreSQL; the dashboard server sends the session token as a Bearer header; the API resolves the actor and site role on every request. The browser never calls the API directly.

```mermaid
sequenceDiagram
  autonumber
  actor E as Editor
  participant D as Dashboard (server)
  participant P as PostgreSQL
  participant A as API
  E->>D: email link · Google · password
  D->>P: Auth.js adapter: users, accounts,<br/>verification_tokens, sessions
  D-->>E: HttpOnly session cookie
  E->>D: open /lessons/{id} (server action)
  D->>A: GraphQL + Authorization: Bearer token
  A->>P: sessions ⨝ users, site_memberships
  A-->>D: data allowed for the role (OWNER/ADMIN/EDITOR/…)
```

Sources: `apps/dashboard/auth.ts`, `apps/dashboard/lib/api.ts`, `apps/dashboard/lib/password-login.ts`, `apps/api/src/auth/actor.ts`, `packages/database/src/schema/identity.ts`

### Job queue lifecycle

PostgreSQL-backed queue (jobs table). The worker polls claimJob (FOR UPDATE SKIP LOCKED), renews its lease on long work, and completes or fails with its claim token. Results are applied by the API, only to drafts that still match.

```mermaid
stateDiagram-v2
  [*] --> QUEUED: enqueue (idempotency key per site)
  QUEUED --> RUNNING: claimJob (SKIP LOCKED, lease + claim token)
  RUNNING --> RUNNING: renewJobLease
  RUNNING --> SUCCEEDED: completeJob (result applied by API)
  RUNNING --> QUEUED: failJob retryable / lease expired
  RUNNING --> FAILED: attempts exhausted / permanent error
  QUEUED --> CANCELLED
  SUCCEEDED --> [*]
  FAILED --> [*]
```

Sources: `apps/api/src/modules/jobs/service.ts`, `packages/database/src/schema/jobs.ts`, `services/python-engine/src/content_engine/jobs.py`, `services/python-engine/src/content_engine/worker.py`

### Worker job types

Ten job types handled by content_engine.jobs.JobRunner. Each reads its payload from the API and returns a result through completeJob; audio is uploaded through API-issued signed URLs. On the test stack, TTS_PROVIDER=fake and TRANSLATION_PROVIDER=fake replace the outside services.

```mermaid
flowchart LR
  W["JobRunner<br/>(polls every 3 s)"]
  subgraph spacy["spaCy en_core_web_sm (local)"]
    a1["analysis.draft<br/>analysis/sentences.py"]
    a2["dictionary.words<br/>dictionary/words.py"]
    a3["vocab.suggest<br/>vocab/suggest.py"]
  end
  subgraph qwen["Local LLM · Qwen3-14B"]
    b1["translations.translate<br/>translations/translate.py"]
    b2["translations.chunks<br/>translations/chunks.py"]
    b3["translations.chunklinks<br/>translations/chunk_links.py"]
    b4["questions.suggest<br/>questions/draft.py"]
    b5["dictionary.translate<br/>dictionary/translate.py"]
  end
  subgraph tts["ElevenLabs"]
    c1["tts.generate<br/>voice-overs + word timings"]
    c2["dictionary.voice<br/>UK + US word sounds"]
  end
  W --> spacy & qwen & tts
```

Sources: `services/python-engine/src/content_engine/jobs.py`, `services/python-engine/src/content_engine/tts/providers.py`, `services/python-engine/src/content_engine/vocab/llm.py`, `services/python-engine/src/content_engine/vocab/nlp.py`

### Publishing and the dictionary

Publishing freezes the revision, queues the lesson's words and phrases for the Quick dictionary, and refreshes the website's cache. New words are translated (local AI, Vietnamese gaps) and voiced once (ElevenLabs), then reused by every lesson.

```mermaid
sequenceDiagram
  autonumber
  actor E as Editor
  participant A as API
  participant J as jobs table
  participant K as Worker
  participant X as ElevenLabs / Qwen
  participant W as Website
  E->>A: publishNow (all four lesson parts done)
  A->>A: freeze revision, set published pointer
  A->>J: dictionary.words + dictionary.voice (phrases)
  A->>W: revalidate tags
  K->>J: claim dictionary.words
  K-->>A: words + phrase candidates (spaCy)
  A->>A: match Wiktionary reference, create entries
  A->>J: dictionary.translate, dictionary.voice
  K->>X: translate gaps / voice UK+US (once per word)
  K-->>A: upload audio, completeJob
  A->>W: revalidate lesson
```

Sources: `apps/api/src/modules/resources/editorial.ts`, `apps/api/src/modules/dictionary/service.ts`, `apps/api/src/resolvers/audio.ts`, `apps/api/src/modules/revalidate.ts`

### Lesson preparation pipeline

From the editor's three files to a published bilingual lesson. Everything AI-made is a draft until an editor approves it. Chunk links need an approved analysis and a translation of the same sentence.

```mermaid
flowchart LR
  files["Script · Questions · Vocabulary files<br/>(.txt/.docx, read in the browser)"] --> draft["Draft revision"]
  draft --> voice["Voice-over<br/>tts.generate → approve"]
  draft --> qs["Questions<br/>editor file or questions.suggest"]
  draft --> lex["Lexical vocabulary<br/>sheet parser (no AI)"]
  draft --> ana["Analysis Mode<br/>analysis.draft (spaCy) → approve"]
  draft --> tr["Translations vi/fr/de<br/>translations.translate (Qwen) → approve"]
  ana --> cl["Chunk links<br/>translations.chunklinks (Qwen)"]
  tr --> cl
  ana --> ct["Chunk-by-chunk (vi)<br/>translations.chunks (Qwen) → approve"]
  voice & qs & lex --> pub{"Publish<br/>(4 parts done)"}
  ana & tr & cl & ct -. optional .-> pub
  pub --> live["Published revision<br/>(immutable)"]
```

Sources: `apps/dashboard/components/lesson-editor.tsx`, `apps/api/src/modules/analysis/service.ts`, `apps/api/src/modules/translations/service.ts`, `apps/api/src/modules/translations/chunks.ts`, `apps/api/src/modules/translations/chunk-links.ts`

### ER: content and identity

Site-scoped tables with composite (id, site_id) foreign keys. A resource has localizations; each localization points at one draft and one published revision. Published revisions never change.

```mermaid
erDiagram
  sites ||--o{ site_memberships : has
  users ||--o{ site_memberships : "member of"
  users ||--o{ sessions : has
  users ||--o{ accounts : has
  users ||--o| user_passwords : has
  sites ||--o{ resources : owns
  resources ||--o{ resource_localizations : "per locale"
  resource_localizations ||--o{ resource_revisions : versions
  resource_localizations }o--o| resource_revisions : "draft / published"
  resource_revisions ||--o{ revision_topics : tagged
  topics ||--o{ revision_topics : ""
  resource_revisions ||--o{ revision_exam_labels : ""
  exam_labels ||--o{ revision_exam_labels : ""
  resources ||--o{ resource_relations : related
  sites ||--o{ media_assets : stores
  resource_revisions ||--o{ revision_media : uses
  media_assets ||--o{ revision_media : ""
  resource_revisions ||--o{ audio_tracks : "voice-overs"
  media_assets ||--o{ audio_tracks : file
  resource_revisions ||--o{ exercise_sets : has
  exercise_sets ||--o{ questions : has
  questions ||--o{ question_options : has
  questions ||--o| answer_keys : "private key"
  resource_revisions ||--o{ question_suggestions : "AI drafts"
  sites ||--o{ jobs : queue
  sites ||--o{ audit_events : log
```

Sources: `packages/database/src/schema/identity.ts`, `packages/database/src/schema/content.ts`, `packages/database/src/schema/assessment.ts`, `packages/database/src/schema/jobs.ts`, `packages/database/src/schema/audit.ts`

### ER: language features

Per-revision language layers (translations, analyses, chunk translations, lexical items, word map) and the site-wide dictionary. dictionary_reference is shared, imported from Wiktionary, with no foreign keys.

```mermaid
erDiagram
  resource_revisions ||--o{ sentence_translations : "vi/fr/de (+ chunk_links)"
  resource_revisions ||--o{ sentence_analyses : "parts + clauses"
  resource_revisions ||--o{ chunk_translations : "chunk by chunk (vi)"
  resource_revisions ||--o{ lexical_items : "vocabulary sheet"
  resource_revisions ||--o{ revision_words : "word map"
  dictionary_entries ||--o{ revision_words : "card for"
  sites ||--o{ dictionary_entries : "Quick dictionary"
  sites ||--o{ dictionary_phrases : "item sounds"
  sites ||--o| dictionary_settings : "voices, credits"
  media_assets ||--o{ dictionary_entries : "UK/US audio"
  media_assets ||--o{ dictionary_phrases : "UK/US audio"
  dictionary_reference }o..o{ dictionary_entries : "copied from (no FK)"
  sites ||--o{ lexical_entries : "word bank"
  lexical_entries ||--o{ lexical_senses : has
  lexical_senses ||--o{ lexical_sense_revisions : versions
  lexical_sense_revisions ||--o{ lexical_examples : ""
  lexical_sense_revisions ||--o{ lexical_pronunciations : ""
  lexical_sense_revisions ||--o{ lexical_glosses : ""
  lexical_sense_revisions ||--o{ lexical_relations : ""
  resource_revisions ||--o{ lexical_annotations : "linked words"
  lexical_sense_revisions ||--o{ lexical_annotations : ""
  resource_revisions ||--o{ collection_items : ""
  resource_revisions ||--o{ vocabulary_suggestions : "AI drafts"
```

Sources: `packages/database/src/schema/translations.ts`, `packages/database/src/schema/analysis.ts`, `packages/database/src/schema/lexical-items.ts`, `packages/database/src/schema/dictionary.ts`, `packages/database/src/schema/lexicon.ts`

## Proposed architecture (not implemented)

### Proposed: Proposed production deployment

PROPOSED, not implemented. Moves media to object storage behind a CDN (the storage module already expects an S3-compatible driver), runs PostgreSQL as a managed service with backups, keeps the API stateless so it can run more than one replica, and moves the LLM to a supervised GPU host or a hosted model.

```mermaid
flowchart LR
  user(["Learners / Editors"]) --> cdn["CDN<br/>(pages + media)"]
  cdn --> web["Website<br/>(container or Vercel)"]
  cdn --> r2[("Object storage<br/>R2 / S3-compatible")]
  user --> dash["Dashboard"]
  web & dash --> lb["API replicas ×N<br/>(stateless)"]
  lb --> pg[("Managed PostgreSQL<br/>backups + PITR")]
  lb --> redis[("Shared rate limit /<br/>download cache")]
  lb -- "presigned uploads" --> r2
  workers["Workers ×N"] --> lb
  workers --> gpu["LLM service<br/>(supervised GPU host)"]
  workers --> tts["ElevenLabs (commercial plan)"]
  dash --> mail["Transactional email"]
```

Sources: `AGENTS.md §9, §12`, `apps/api/src/modules/media/storage.ts (driver note)`, `docs/ROADMAP.md`

### Proposed: Proposed environments and delivery

PROPOSED. Separates the browser-test database from development data (today they share one), merges the stacked feature branches into main in order, and adds a deploy step after the existing CI checks.

```mermaid
flowchart LR
  dev["Developer branch"] --> pr["Pull request"]
  pr --> ci["CI (exists)<br/>codegen drift · format · lint · types<br/>schema drift · tests · build · pytest · e2e"]
  ci --> main["main"]
  main --> stg["Staging<br/>own DB + storage"]
  stg --> prod["Production"]
  subgraph local["Local"]
    devdb[("dev database")]
    testdb[("separate e2e database<br/>(compose project: english-skills-test)")]
  end
```

Sources: `.github/workflows/ci.yml`, `package.json (e2e:stack)`, `infrastructure/docker-compose.yml`

### Proposed: Proposed learner accounts (Phase 5)

PROPOSED, from the roadmap's Phase 5. Learner data kept private and separate from editorial data, tied to exact published revisions so later edits never change past results.

```mermaid
erDiagram
  users ||--o{ practice_attempts : makes
  resource_revisions ||--o{ practice_attempts : "exact revision"
  practice_attempts ||--o{ attempt_answers : has
  users ||--o{ bookmarks : saves
  users ||--o{ lesson_progress : tracks
  users ||--o{ vocabulary_saves : collects
  vocabulary_saves ||--o{ review_events : "spaced repetition"
```

Sources: `AGENTS.md §5.4, §5.5`, `docs/ROADMAP.md`

## Technology stack

### Web apps

| Technology | Version | Where |
|---|---|---|
| Next.js | 16.4.6 | `apps/website, apps/dashboard` |
| React | 19.3.1 | `apps/*/package.json` |
| Tailwind CSS | 4.3.5 | `apps/*/app/globals.css, packages/ui/src/theme.css` |
| Auth.js (next-auth) | 5.0.0-beta.32 | `apps/dashboard/auth.ts` |
| Tiptap | 3.33.0 | `apps/dashboard (lesson text editor)` |
| Nodemailer | 8.0.11 | `apps/dashboard (email sign-in links)` |

### API

| Technology | Version | Where |
|---|---|---|
| GraphQL Yoga | 6.0.1 | `apps/api/src/app.ts` |
| graphql | 16.15.0 | `packages/graphql` |
| Drizzle ORM | 0.45.4 | `packages/database, apps/api` |
| postgres (driver) | 3.4.9 | `packages/database` |
| DataLoader | 2.2.3 | `apps/api/src/graphql/loaders.ts` |
| Zod | 4.6.7 | `input validation everywhere` |
| pdfkit · fontkit · docx | 0.20.2 · 2.0.4 · 9.15.3 | `apps/api/src/modules/downloads` |
| esbuild | 0.28.2 | `apps/api/build.mjs` |

### Shared

| Technology | Version | Where |
|---|---|---|
| GraphQL Code Generator | 7.4.6 (cli) | `packages/graphql/codegen.ts` |
| @urql/core | 6.0.3 | `packages/graphql (typed client)` |
| drizzle-kit | 0.31.11 | `packages/database/migrations` |
| TypeScript | 6.0.3 | `all workspaces` |

### Worker (Python)

| Technology | Version | Where |
|---|---|---|
| Python | 3.14 image (≥3.13) | `services/python-engine/Dockerfile` |
| spaCy + en_core_web_sm | 3.8.18 | `services/python-engine/src/content_engine/vocab/nlp.py, services/python-engine/src/content_engine/analysis/, services/python-engine/src/content_engine/dictionary/words.py` |
| wordfreq | 3.1.1 | `services/python-engine/src/content_engine/vocab/suggest.py` |
| httpx · pydantic | 0.28.1 · 2.14.3 | `services/python-engine/src/content_engine/graphql_client.py, services/python-engine/src/content_engine/jobs.py` |
| uv · ruff · mypy · pytest | locked | `pyproject.toml, uv.lock` |

### Data & infrastructure

| Technology | Version | Where |
|---|---|---|
| PostgreSQL | 17-alpine (pinned digest) | `infrastructure/docker-compose.yml` |
| Node.js | 22-alpine (pinned digest) | `infrastructure/docker/*.Dockerfile` |
| Docker Compose via Colima | — | `infrastructure/docker-compose.yml` |
| Local media storage | signed URLs | `apps/api/src/modules/media/storage.ts` |

### Outside services

| Technology | Version | Where |
|---|---|---|
| ElevenLabs | eleven_multilingual_v2 | `services/python-engine/src/content_engine/tts/providers.py` |
| llama.cpp server + Qwen3-14B Q4_K_M | host :8400 | `docs/adr/0007-vocabulary-suggestions.md` |
| Wiktionary (kaikki.org) + ipa-dict | CC BY-SA 4.0 / MIT | `apps/api/src/modules/dictionary/reference.ts` |
| Google OAuth (optional) | — | `apps/dashboard/auth.ts` |

### Quality

| Technology | Version | Where |
|---|---|---|
| Vitest | 5.1.0 | `apps/api/test (25 files), packages/*` |
| Playwright | 1.65.0 | `e2e/ (18 specs)` |
| pytest | 9.2.0 | `services/python-engine/tests (12 files)` |
| ESLint · Prettier | 9.39.5 · 3.9.10 | `eslint.config.*, print width 120` |
| GitHub Actions CI | — | `.github/workflows/ci.yml` |

## Module responsibilities

| Module | Area | Responsibility | Source |
|---|---|---|---|
| Website | apps | Public learning site: home, reading library with search, lesson page (tabs, player, translations, Analysis Mode, chunk links, downloads), Dictionary page, levels, topics, credits, themes. | `apps/website/app/`<br>`apps/website/components/reading-experience.tsx`<br>`apps/website/lib/api.ts` |
| Dashboard | apps | Editorial UI: invite-only sign-in, lesson editor (script, voice-over, vocabulary, questions, translation, Analysis Mode), Reading Library, Quick dictionary admin, word bank. | `apps/dashboard/app/(editor)/`<br>`apps/dashboard/components/lesson-editor.tsx`<br>`apps/dashboard/auth.ts` |
| API server | api | HTTP entry: GraphQL Yoga with limits, media and download routes, health; builds the request context (actor, site, loaders). | `apps/api/src/server.ts`<br>`apps/api/src/app.ts`<br>`apps/api/src/context.ts` |
| Resources | api | Drafts, optimistic locking, review/publish, public queries with cursor paging and search, revalidation of website caches. | `apps/api/src/modules/resources/`<br>`apps/api/src/modules/revalidate.ts` |
| Assessment | api | Exercise sets and questions (IELTS types), private answer keys, server-side grading, AI question drafts. | `apps/api/src/modules/assessment/` |
| Audio + TTS | api | Voice-over jobs, word timings, approval, job uploads (signed), public tracks. | `apps/api/src/modules/audio/`<br>`apps/api/src/modules/tts/`<br>`apps/api/src/resolvers/audio.ts` |
| Translations | api | Sentence translations (vi/fr/de), chunk-by-chunk translations (vi), chunk links between analysed chunks and translations. | `apps/api/src/modules/translations/service.ts`<br>`apps/api/src/modules/translations/chunks.ts`<br>`apps/api/src/modules/translations/chunk-links.ts` |
| Analysis Mode | api | Sentence parts (SVOCA) and clauses: worker drafts, editor corrections and approval, sync with script saves. | `apps/api/src/modules/analysis/service.ts` |
| Lexical items | api | Parses the editor's vocabulary sheet into lesson items (no AI); per-language meanings; item sounds. | `apps/api/src/modules/lexical-items/` |
| Dictionary | api | Wiktionary reference import, site entries and phrases, voicing with credit limits, Dictionary page search. | `apps/api/src/modules/dictionary/`<br>`apps/api/src/dictionary/import-cli.ts` |
| Lexicon | api | Editorial word bank (entries, senses, revisions) and vocabulary suggestions from the script. | `apps/api/src/modules/lexicon/` |
| Downloads | api | Reading test, answer key, vocabulary and Analysis Mode files as PDF and Word, from the published revision. | `apps/api/src/modules/downloads/` |
| Jobs | api | PostgreSQL job queue: enqueue with idempotency keys, atomic claim, leases, retries. | `apps/api/src/modules/jobs/service.ts` |
| Media | api | Local storage driver with HMAC-signed links and Range support; lasting published and word links. | `apps/api/src/modules/media/` |
| Identity & limits | api | Actor from session token, site roles, rate limiting, audit events, request limits. | `apps/api/src/auth/actor.ts`<br>`apps/api/src/modules/rate-limit.ts`<br>`apps/api/src/modules/audit.ts`<br>`apps/api/src/graphql/limits.ts` |
| Database package | packages | Drizzle schema (44 tables), 29 migrations, connection, test harness. | `packages/database/src/schema/`<br>`packages/database/migrations/` |
| GraphQL package | packages | Schema-first SDL (13 files), operations for each app, generated types and typed documents. | `packages/graphql/schema/`<br>`packages/graphql/operations/`<br>`packages/graphql/src/generated/` |
| UI package | packages | Shared React: LessonLayout, RichTextRenderer, ExerciseRenderer, Analysis legend and sentences, theme tokens. | `packages/ui/src/` |
| Config package | packages | Environment validation, title case, shared tsconfig. | `packages/config/src/env.ts`<br>`packages/config/src/title-case.ts` |
| Worker | worker | Polling job runner; GraphQL client; ten job handlers; fake providers for tests. | `services/python-engine/src/content_engine/worker.py`<br>`services/python-engine/src/content_engine/jobs.py` |
| NLP (spaCy) | worker | Vocabulary candidates, dictionary words and phrases, Analysis Mode drafts. | `services/python-engine/src/content_engine/vocab/nlp.py`<br>`services/python-engine/src/content_engine/dictionary/words.py`<br>`services/python-engine/src/content_engine/analysis/sentences.py` |
| LLM tasks | worker | Translation, chunk translation, chunk links, question drafts, dictionary translations through an OpenAI-compatible local server. | `services/python-engine/src/content_engine/vocab/llm.py`<br>`services/python-engine/src/content_engine/translations/`<br>`services/python-engine/src/content_engine/questions/draft.py` |
| Speech | worker | ElevenLabs provider, silent fake provider, word-timing alignment. | `services/python-engine/src/content_engine/tts/` |
| Infrastructure | infra | Compose stack, Dockerfiles, build-cache pruning. | `infrastructure/docker-compose.yml`<br>`infrastructure/docker/`<br>`infrastructure/docker-prune-cache.sh` |

## Database tables

44 tables, defined in `packages/database/src/schema/`:

- `identity.ts`: `sites`, `users`, `accounts`, `sessions`, `verification_tokens`, `site_memberships`, `user_passwords`
- `content.ts`: `resources`, `resource_localizations`, `resource_revisions`, `topics`, `revision_topics`, `exam_labels`, `revision_exam_labels`, `resource_relations`, `media_assets`, `revision_media`, `audio_tracks`
- `assessment.ts`: `exercise_sets`, `questions`, `question_options`, `answer_keys`, `question_suggestions`
- `lexicon.ts`: `lexical_entries`, `lexical_senses`, `lexical_sense_revisions`, `lexical_examples`, `lexical_pronunciations`, `lexical_glosses`, `lexical_relations`, `collection_items`, `lexical_annotations`, `vocabulary_suggestions`
- `lexical-items.ts`: `lexical_items`
- `translations.ts`: `sentence_translations`, `chunk_translations`
- `analysis.ts`: `sentence_analyses`
- `dictionary.ts`: `dictionary_reference`, `dictionary_entries`, `revision_words`, `dictionary_settings`, `dictionary_phrases`
- `jobs.ts`: `jobs`
- `audit.ts`: `audit_events`

## Feature status

| Feature | Status | ADR | Source |
|---|---|---|---|
| Reading lessons, library, levels, topics, search | built | 0003 | `apps/website/app/reading/`<br>`apps/api/src/modules/resources/public.ts` |
| Editorial dashboard with invite-only sign-in | built | 0003 | `apps/dashboard/auth.ts`<br>`apps/dashboard/app/(editor)/` |
| Voice-overs with read-along (ElevenLabs) | built | 0005 | `apps/api/src/modules/audio/`<br>`apps/website/components/audio-player.tsx` |
| Four lesson parts and publish checklist | built | 0006 | `apps/api/src/modules/resources/checklist.ts` |
| Vocabulary suggestions (editor only) | built | 0007 | `apps/api/src/modules/lexicon/suggestions.ts` |
| IELTS questions, AI drafts, grading | built | 0008 | `apps/api/src/modules/assessment/` |
| Sentence translations vi / fr / de | built | 0009 | `apps/api/src/modules/translations/service.ts` |
| Lexical vocabulary from editor sheets | built | 0011 | `apps/api/src/modules/lexical-items/sheet.ts` |
| Lesson from three files | built | 0012 | `apps/dashboard/lib/script-file.ts`<br>`apps/dashboard/lib/question-file.ts` |
| Downloads (PDF / Word) and Download tab | built | 0013 | `apps/api/src/modules/downloads/`<br>`apps/website/components/download-panel.tsx` |
| Quick dictionary data, Dictionary page | built | 0014, 0016 | `apps/api/src/modules/dictionary/`<br>`apps/website/app/dictionary/page.tsx` |
| Quick dictionary card on the article | off | 0014 | `apps/website/components/quick-dictionary.tsx (quickDictionary prop = false)` |
| Lexical vocabulary sounds | built | 0015 | `apps/api/src/modules/dictionary/service.ts` |
| Licences and credits page | built | 0017 | `apps/website/app/credits/page.tsx` |
| Dictionary phrases | built | 0018 | `services/python-engine/src/content_engine/dictionary/words.py` |
| Analysis Mode (SVOCA + clauses) | built | 0019 | `apps/api/src/modules/analysis/`<br>`apps/website/components/analysis-marks.tsx` |
| Word links between sentence and translation | removed | 0020 | `superseded by ADR 0021 / 0022` |
| Chunk-by-chunk translations (vi) | built | 0021 | `apps/api/src/modules/translations/chunks.ts`<br>`apps/website/components/chunk-blocks.tsx` |
| Chunk links with Analysis colours | built | 0022 | `apps/api/src/modules/translations/chunk-links.ts`<br>`apps/website/components/translation-links.ts` |
| Themes: Lavender and Planner | built | — | `apps/website/app/globals.css`<br>`apps/website/lib/theme.ts` |
| Chunk-by-chunk translations fr / de | planned | 0021 | `CHUNK_LOCALES in chunks.ts` |
| Listening lessons (Phase 3) | planned | — | `dashboard nav: 'Listening Studio · Soon'` |
| Question Bank, Blog | planned | — | `dashboard nav: 'Soon'` |
| Learner accounts and progress (Phase 5) | planned | — | `docs/ROADMAP.md` |
| Object storage for media (R2 / S3) | planned | — | `apps/api/src/modules/media/storage.ts` |
| Two-step sign-in for editors | planned | 0003 | `apps/dashboard/auth.ts` |

## Technical debt and risks

| ID | Severity | Kind | Risk | Fix | Evidence |
|---|---|---|---|---|---|
| R1 | high | Delivery | **Almost nothing is on main**: main holds only commit 24fd917 (Phase 0). 104 commits sit on a stack of 55 local feature branches, merged into each other but never into main. | Review and merge the stack into main in order, starting from the oldest branch; then work in short branches off main. | `git rev-list --count main..HEAD` |
| R2 | high | Data | **Browser tests share the development database**: pnpm e2e:stack runs the same compose project and volume. Test lessons appear in the public library, and stand-in data (fake audio, '[VI]' translations) has to be tracked and replaced. | Give the e2e stack its own compose project and database volume. | `package.json e2e:stack; dictionary_entries.audio_provider` |
| R3 | medium | Storage | **Media lives on a local Docker volume**: The only storage driver serves files from the API process. Replaced voice files are never deleted (about 1,456 word files for about 722 in use). | Add the S3-compatible driver (R2) and a clean-up job for unreferenced assets. | `apps/api/src/modules/media/storage.ts` |
| R4 | medium | Operations | **Local AI is started by hand**: llama-server (Qwen3-14B, CPU, ~9 GB RAM) runs outside Docker; when it is down, AI jobs finish with nothing and the editor must retry. | Run it as a supervised service, or use a hosted model with a usage limit. | `docs/adr/0007-vocabulary-suggestions.md; LLM_BASE_URL in docker-compose.yml` |
| R5 | medium | Scalability | **Per-process state in the API**: Rate limits and the download cache (60 files) live in one process's memory, so more API replicas would not share them. | Move both to PostgreSQL or Redis before running more than one API replica. | `apps/api/src/modules/rate-limit.ts; apps/api/src/modules/downloads/handler.ts` |
| R6 | medium | Throughput | **One worker, one job at a time**: The worker polls every 3 s and runs jobs in turn; a long translation blocks voicing and analysis. | Run a second worker for fast jobs, or split job types across workers (the claim already supports it). | `services/python-engine/src/content_engine/worker.py` |
| R7 | medium | Legal | **Commercial use not yet cleared**: ElevenLabs needs a paid plan for commercial audio; the Qwen3 model licence and the credits need a lawyer's check. | Do the three pre-launch checks in ADR 0017. | `docs/adr/0017-licences-and-credits.md` |
| R8 | medium | Security | **Two-step sign-in not built**: Editors sign in with an email link, Google or a password only. | Add a second factor for editors before going public. | `apps/dashboard/auth.ts` |
| R9 | low | Quality | **spaCy small model drafts are often wrong on O/C/A**: Analysis drafts need an editor's check, which costs time per lesson. | Try en_core_web_trf (bigger image) or LLM-assisted drafts, measured on approved sentences. | `docs/adr/0019-analysis-mode.md` |
| R10 | low | Code | **Switched-off code paths**: The Quick dictionary card stays in the code behind a prop set to false; the Chunk by chunk mode loses bold marks. | Decide to keep or remove the card and the Chunk by chunk mode. | `apps/website/components/reading-experience.tsx; docs/adr/0021-chunk-translations.md` |
| R11 | low | Data | **One meaning per dictionary word**: Each Quick dictionary entry has one meaning site-wide, chosen from Wiktionary. | Keep editor corrections; consider sense choice per lesson later. | `docs/adr/0014-quick-dictionary.md` |

## Recommendations

| # | Recommendation | Why | Effort |
|---|---|---|---|
| 1 | Merge the branch stack into main | Everything since Phase 0 exists only on feature branches (R1). | S–M |
| 2 | Separate the e2e database | Stops test lessons and stand-ins leaking into development data (R2). | S |
| 3 | Clear commercial use (ElevenLabs plan, Qwen3 licence, lawyer) | Needed before launch (R7). | S |
| 4 | Add object storage + asset clean-up | Production media and disk growth (R3). | M |
| 5 | Supervise or host the LLM | AI jobs silently do nothing when it is down (R4). | M |
| 6 | Shared state for rate limits and downloads | Required for more than one API replica (R5). | M |
| 7 | Second worker / job routing | Long AI jobs block others (R6). | S |
| 8 | Two-step sign-in for editors | Security before going public (R8). | M |
