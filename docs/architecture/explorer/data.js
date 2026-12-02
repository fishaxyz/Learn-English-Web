/* global window -- loaded as a plain browser script */
/*
 * Architecture data for the Architecture Explorer and docs/architecture/README.md (generated from this file).
 * Every fact here was read from the repository on the date below: docker-compose, package manifests, the Drizzle
 * schema, API modules and resolvers, the Python worker, the ADRs and git. "Proposed" items are marked as such and
 * are NOT implemented.
 */
window.ARCHITECTURE = {
  meta: {
    project: "Learn-English-Web",
    product: "English Skills",
    analysedOn: "2026-12-02",
    branch: "feature/chunk-links",
    commit: "007ec46",
    commitDate: "2026-11-30",
    mainCommit: "24fd917 (init project infrastructure)",
    commitsAheadOfMain: 104,
    localBranches: 55,
  },

  /* ------------------------------------------------------------------ diagrams */
  diagrams: [
    {
      id: "context",
      view: "current",
      group: "System",
      title: "System context",
      summary:
        "Who uses the system and which outside services it talks to. Learners read on the website; editors prepare lessons in the dashboard; one GraphQL API owns all business rules and data; a Python worker runs slow jobs.",
      sources: [
        "infrastructure/docker-compose.yml",
        "apps/api/src/server.ts",
        "services/python-engine/src/content_engine/worker.py",
        "AGENTS.md",
      ],
      code: `flowchart LR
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
  kaikki -. "pnpm docker:dictionary-import" .-> api`,
    },
    {
      id: "docker",
      view: "current",
      group: "Infrastructure",
      title: "Docker infrastructure",
      summary:
        "Compose project 'english-skills': six services, two named volumes. All ports bind to 127.0.0.1. migrate runs Drizzle migrations once and must succeed before the API starts. The worker reaches the host's LLM through host.docker.internal.",
      sources: [
        "infrastructure/docker-compose.yml",
        "infrastructure/docker/api.Dockerfile",
        "infrastructure/docker/next.Dockerfile",
        "services/python-engine/Dockerfile",
        "package.json (docker:* scripts)",
      ],
      code: `flowchart TB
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
  api -. "DATABASE_URL" .-> pg`,
    },
    {
      id: "monorepo",
      view: "current",
      group: "Codebase",
      title: "Monorepo structure",
      summary:
        "pnpm workspace: three apps, four shared packages, one Python service. Arrows show workspace dependencies (package.json 'workspace:*').",
      sources: ["pnpm-workspace.yaml", "apps/*/package.json", "packages/*/package.json", "services/python-engine/pyproject.toml"],
      code: `flowchart LR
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
  e2e -. "drives running stack" .-> web & dash`,
    },
    {
      id: "api-modules",
      view: "current",
      group: "Codebase",
      title: "API modules",
      summary:
        "apps/api/src: resolvers are thin (authorize, validate, call a module); modules own transactions and rules. HTTP routes outside GraphQL serve media, downloads and health.",
      sources: ["apps/api/src/app.ts", "apps/api/src/resolvers/", "apps/api/src/modules/", "apps/api/src/graphql/limits.ts"],
      code: `flowchart TB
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
  R --> audit["audit.ts"]`,
    },
    {
      id: "read-flow",
      view: "current",
      group: "Data flow",
      title: "Learner reads a lesson",
      summary:
        "Public pages are Server Components. Queries are cached by tag and refreshed when a lesson is published. Interactive parts (player, highlights, Analysis Mode, chunk links) are client islands; audio and files come straight from the API.",
      sources: [
        "apps/website/app/reading/[slug]/page.tsx",
        "apps/website/lib/api.ts",
        "apps/website/components/reading-experience.tsx",
        "apps/api/src/modules/resources/public.ts",
        "apps/api/src/modules/media/storage.ts",
      ],
      code: `sequenceDiagram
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
  Note over L,W: Analysis colours, chunk links and read-along use the<br/>CSS Highlight API: no re-render of the text`,
    },
    {
      id: "auth-flow",
      view: "current",
      group: "Data flow",
      title: "Editor sign-in and API calls",
      summary:
        "Invite-only. Auth.js v5 in the dashboard writes sessions to PostgreSQL; the dashboard server sends the session token as a Bearer header; the API resolves the actor and site role on every request. The browser never calls the API directly.",
      sources: [
        "apps/dashboard/auth.ts",
        "apps/dashboard/lib/api.ts",
        "apps/dashboard/lib/password-login.ts",
        "apps/api/src/auth/actor.ts",
        "packages/database/src/schema/identity.ts",
      ],
      code: `sequenceDiagram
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
  A-->>D: data allowed for the role (OWNER/ADMIN/EDITOR/…)`,
    },
    {
      id: "jobs",
      view: "current",
      group: "Data flow",
      title: "Job queue lifecycle",
      summary:
        "PostgreSQL-backed queue (jobs table). The worker polls claimJob (FOR UPDATE SKIP LOCKED), renews its lease on long work, and completes or fails with its claim token. Results are applied by the API, only to drafts that still match.",
      sources: [
        "apps/api/src/modules/jobs/service.ts",
        "packages/database/src/schema/jobs.ts",
        "services/python-engine/src/content_engine/jobs.py",
        "services/python-engine/src/content_engine/worker.py",
      ],
      code: `stateDiagram-v2
  [*] --> QUEUED: enqueue (idempotency key per site)
  QUEUED --> RUNNING: claimJob (SKIP LOCKED, lease + claim token)
  RUNNING --> RUNNING: renewJobLease
  RUNNING --> SUCCEEDED: completeJob (result applied by API)
  RUNNING --> QUEUED: failJob retryable / lease expired
  RUNNING --> FAILED: attempts exhausted / permanent error
  QUEUED --> CANCELLED
  SUCCEEDED --> [*]
  FAILED --> [*]`,
    },
    {
      id: "worker",
      view: "current",
      group: "Data flow",
      title: "Worker job types",
      summary:
        "Ten job types handled by content_engine.jobs.JobRunner. Each reads its payload from the API and returns a result through completeJob; audio is uploaded through API-issued signed URLs. On the test stack, TTS_PROVIDER=fake and TRANSLATION_PROVIDER=fake replace the outside services.",
      sources: [
        "services/python-engine/src/content_engine/jobs.py",
        "services/python-engine/src/content_engine/tts/providers.py",
        "services/python-engine/src/content_engine/vocab/llm.py",
        "services/python-engine/src/content_engine/vocab/nlp.py",
      ],
      code: `flowchart LR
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
  W --> spacy & qwen & tts`,
    },
    {
      id: "publish-flow",
      view: "current",
      group: "Data flow",
      title: "Publishing and the dictionary",
      summary:
        "Publishing freezes the revision, queues the lesson's words and phrases for the Quick dictionary, and refreshes the website's cache. New words are translated (local AI, Vietnamese gaps) and voiced once (ElevenLabs), then reused by every lesson.",
      sources: [
        "apps/api/src/modules/resources/editorial.ts",
        "apps/api/src/modules/dictionary/service.ts",
        "apps/api/src/resolvers/audio.ts",
        "apps/api/src/modules/revalidate.ts",
      ],
      code: `sequenceDiagram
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
  A->>W: revalidate lesson`,
    },
    {
      id: "prep-flow",
      view: "current",
      group: "Data flow",
      title: "Lesson preparation pipeline",
      summary:
        "From the editor's three files to a published bilingual lesson. Everything AI-made is a draft until an editor approves it. Chunk links need an approved analysis and a translation of the same sentence.",
      sources: [
        "apps/dashboard/components/lesson-editor.tsx",
        "apps/api/src/modules/analysis/service.ts",
        "apps/api/src/modules/translations/service.ts",
        "apps/api/src/modules/translations/chunks.ts",
        "apps/api/src/modules/translations/chunk-links.ts",
      ],
      code: `flowchart LR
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
  pub --> live["Published revision<br/>(immutable)"]`,
    },
    {
      id: "er-content",
      view: "current",
      group: "Database",
      title: "ER: content and identity",
      summary:
        "Site-scoped tables with composite (id, site_id) foreign keys. A resource has localizations; each localization points at one draft and one published revision. Published revisions never change.",
      sources: [
        "packages/database/src/schema/identity.ts",
        "packages/database/src/schema/content.ts",
        "packages/database/src/schema/assessment.ts",
        "packages/database/src/schema/jobs.ts",
        "packages/database/src/schema/audit.ts",
      ],
      code: `erDiagram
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
  sites ||--o{ audit_events : log`,
    },
    {
      id: "er-learning",
      view: "current",
      group: "Database",
      title: "ER: language features",
      summary:
        "Per-revision language layers (translations, analyses, chunk translations, lexical items, word map) and the site-wide dictionary. dictionary_reference is shared, imported from Wiktionary, with no foreign keys.",
      sources: [
        "packages/database/src/schema/translations.ts",
        "packages/database/src/schema/analysis.ts",
        "packages/database/src/schema/lexical-items.ts",
        "packages/database/src/schema/dictionary.ts",
        "packages/database/src/schema/lexicon.ts",
      ],
      code: `erDiagram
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
  resource_revisions ||--o{ vocabulary_suggestions : "AI drafts"`,
    },

    /* ---------------------------------------------------------- proposed (future) */
    {
      id: "future-deploy",
      view: "future",
      group: "Proposed",
      title: "Proposed production deployment",
      summary:
        "PROPOSED, not implemented. Moves media to object storage behind a CDN (the storage module already expects an S3-compatible driver), runs PostgreSQL as a managed service with backups, keeps the API stateless so it can run more than one replica, and moves the LLM to a supervised GPU host or a hosted model.",
      sources: ["AGENTS.md §9, §12", "apps/api/src/modules/media/storage.ts (driver note)", "docs/ROADMAP.md"],
      code: `flowchart LR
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
  dash --> mail["Transactional email"]`,
    },
    {
      id: "future-envs",
      view: "future",
      group: "Proposed",
      title: "Proposed environments and delivery",
      summary:
        "PROPOSED. Separates the browser-test database from development data (today they share one), merges the stacked feature branches into main in order, and adds a deploy step after the existing CI checks.",
      sources: [".github/workflows/ci.yml", "package.json (e2e:stack)", "infrastructure/docker-compose.yml"],
      code: `flowchart LR
  dev["Developer branch"] --> pr["Pull request"]
  pr --> ci["CI (exists)<br/>codegen drift · format · lint · types<br/>schema drift · tests · build · pytest · e2e"]
  ci --> main["main"]
  main --> stg["Staging<br/>own DB + storage"]
  stg --> prod["Production"]
  subgraph local["Local"]
    devdb[("dev database")]
    testdb[("separate e2e database<br/>(compose project: english-skills-test)")]
  end`,
    },
    {
      id: "future-learners",
      view: "future",
      group: "Proposed",
      title: "Proposed learner accounts (Phase 5)",
      summary:
        "PROPOSED, from the roadmap's Phase 5. Learner data kept private and separate from editorial data, tied to exact published revisions so later edits never change past results.",
      sources: ["AGENTS.md §5.4, §5.5", "docs/ROADMAP.md"],
      code: `erDiagram
  users ||--o{ practice_attempts : makes
  resource_revisions ||--o{ practice_attempts : "exact revision"
  practice_attempts ||--o{ attempt_answers : has
  users ||--o{ bookmarks : saves
  users ||--o{ lesson_progress : tracks
  users ||--o{ vocabulary_saves : collects
  vocabulary_saves ||--o{ review_events : "spaced repetition"`,
    },
  ],

  /* --------------------------------------------------------------- tech stack */
  stack: [
    {
      layer: "Web apps",
      items: [
        ["Next.js", "16.4.6", "apps/website, apps/dashboard"],
        ["React", "19.3.1", "apps/*/package.json"],
        ["Tailwind CSS", "4.3.5", "apps/*/app/globals.css, packages/ui/src/theme.css"],
        ["Auth.js (next-auth)", "5.0.0-beta.32", "apps/dashboard/auth.ts"],
        ["Tiptap", "3.33.0", "apps/dashboard (lesson text editor)"],
        ["Nodemailer", "8.0.11", "apps/dashboard (email sign-in links)"],
      ],
    },
    {
      layer: "API",
      items: [
        ["GraphQL Yoga", "6.0.1", "apps/api/src/app.ts"],
        ["graphql", "16.15.0", "packages/graphql"],
        ["Drizzle ORM", "0.45.4", "packages/database, apps/api"],
        ["postgres (driver)", "3.4.9", "packages/database"],
        ["DataLoader", "2.2.3", "apps/api/src/graphql/loaders.ts"],
        ["Zod", "4.6.7", "input validation everywhere"],
        ["pdfkit · fontkit · docx", "0.20.2 · 2.0.4 · 9.15.3", "apps/api/src/modules/downloads"],
        ["esbuild", "0.28.2", "apps/api/build.mjs"],
      ],
    },
    {
      layer: "Shared",
      items: [
        ["GraphQL Code Generator", "7.4.6 (cli)", "packages/graphql/codegen.ts"],
        ["@urql/core", "6.0.3", "packages/graphql (typed client)"],
        ["drizzle-kit", "0.31.11", "packages/database/migrations"],
        ["TypeScript", "6.0.3", "all workspaces"],
      ],
    },
    {
      layer: "Worker (Python)",
      items: [
        ["Python", "3.14 image (≥3.13)", "services/python-engine/Dockerfile"],
        ["spaCy + en_core_web_sm", "3.8.18", "services/python-engine/src/content_engine/vocab/nlp.py, services/python-engine/src/content_engine/analysis/, services/python-engine/src/content_engine/dictionary/words.py"],
        ["wordfreq", "3.1.1", "services/python-engine/src/content_engine/vocab/suggest.py"],
        ["httpx · pydantic", "0.28.1 · 2.14.3", "services/python-engine/src/content_engine/graphql_client.py, services/python-engine/src/content_engine/jobs.py"],
        ["uv · ruff · mypy · pytest", "locked", "pyproject.toml, uv.lock"],
      ],
    },
    {
      layer: "Data & infrastructure",
      items: [
        ["PostgreSQL", "17-alpine (pinned digest)", "infrastructure/docker-compose.yml"],
        ["Node.js", "22-alpine (pinned digest)", "infrastructure/docker/*.Dockerfile"],
        ["Docker Compose via Colima", "—", "infrastructure/docker-compose.yml"],
        ["Local media storage", "signed URLs", "apps/api/src/modules/media/storage.ts"],
      ],
    },
    {
      layer: "Outside services",
      items: [
        ["ElevenLabs", "eleven_multilingual_v2", "services/python-engine/src/content_engine/tts/providers.py"],
        ["llama.cpp server + Qwen3-14B Q4_K_M", "host :8400", "docs/adr/0007-vocabulary-suggestions.md"],
        ["Wiktionary (kaikki.org) + ipa-dict", "CC BY-SA 4.0 / MIT", "apps/api/src/modules/dictionary/reference.ts"],
        ["Google OAuth (optional)", "—", "apps/dashboard/auth.ts"],
      ],
    },
    {
      layer: "Quality",
      items: [
        ["Vitest", "5.1.0", "apps/api/test (25 files), packages/*"],
        ["Playwright", "1.65.0", "e2e/ (18 specs)"],
        ["pytest", "9.2.0", "services/python-engine/tests (12 files)"],
        ["ESLint · Prettier", "9.39.5 · 3.9.10", "eslint.config.*, print width 120"],
        ["GitHub Actions CI", "—", ".github/workflows/ci.yml"],
      ],
    },
  ],

  /* ------------------------------------------------------------------ modules */
  modules: [
    { name: "Website", area: "apps", role: "Public learning site: home, reading library with search, lesson page (tabs, player, translations, Analysis Mode, chunk links, downloads), Dictionary page, levels, topics, credits, themes.", paths: ["apps/website/app/", "apps/website/components/reading-experience.tsx", "apps/website/lib/api.ts"] },
    { name: "Dashboard", area: "apps", role: "Editorial UI: invite-only sign-in, lesson editor (script, voice-over, vocabulary, questions, translation, Analysis Mode), Reading Library, Quick dictionary admin, word bank.", paths: ["apps/dashboard/app/(editor)/", "apps/dashboard/components/lesson-editor.tsx", "apps/dashboard/auth.ts"] },
    { name: "API server", area: "api", role: "HTTP entry: GraphQL Yoga with limits, media and download routes, health; builds the request context (actor, site, loaders).", paths: ["apps/api/src/server.ts", "apps/api/src/app.ts", "apps/api/src/context.ts"] },
    { name: "Resources", area: "api", role: "Drafts, optimistic locking, review/publish, public queries with cursor paging and search, revalidation of website caches.", paths: ["apps/api/src/modules/resources/", "apps/api/src/modules/revalidate.ts"] },
    { name: "Assessment", area: "api", role: "Exercise sets and questions (IELTS types), private answer keys, server-side grading, AI question drafts.", paths: ["apps/api/src/modules/assessment/"] },
    { name: "Audio + TTS", area: "api", role: "Voice-over jobs, word timings, approval, job uploads (signed), public tracks.", paths: ["apps/api/src/modules/audio/", "apps/api/src/modules/tts/", "apps/api/src/resolvers/audio.ts"] },
    { name: "Translations", area: "api", role: "Sentence translations (vi/fr/de), chunk-by-chunk translations (vi), chunk links between analysed chunks and translations.", paths: ["apps/api/src/modules/translations/service.ts", "apps/api/src/modules/translations/chunks.ts", "apps/api/src/modules/translations/chunk-links.ts"] },
    { name: "Analysis Mode", area: "api", role: "Sentence parts (SVOCA) and clauses: worker drafts, editor corrections and approval, sync with script saves.", paths: ["apps/api/src/modules/analysis/service.ts"] },
    { name: "Lexical items", area: "api", role: "Parses the editor's vocabulary sheet into lesson items (no AI); per-language meanings; item sounds.", paths: ["apps/api/src/modules/lexical-items/"] },
    { name: "Dictionary", area: "api", role: "Wiktionary reference import, site entries and phrases, voicing with credit limits, Dictionary page search.", paths: ["apps/api/src/modules/dictionary/", "apps/api/src/dictionary/import-cli.ts"] },
    { name: "Lexicon", area: "api", role: "Editorial word bank (entries, senses, revisions) and vocabulary suggestions from the script.", paths: ["apps/api/src/modules/lexicon/"] },
    { name: "Downloads", area: "api", role: "Reading test, answer key, vocabulary and Analysis Mode files as PDF and Word, from the published revision.", paths: ["apps/api/src/modules/downloads/"] },
    { name: "Jobs", area: "api", role: "PostgreSQL job queue: enqueue with idempotency keys, atomic claim, leases, retries.", paths: ["apps/api/src/modules/jobs/service.ts"] },
    { name: "Media", area: "api", role: "Local storage driver with HMAC-signed links and Range support; lasting published and word links.", paths: ["apps/api/src/modules/media/"] },
    { name: "Identity & limits", area: "api", role: "Actor from session token, site roles, rate limiting, audit events, request limits.", paths: ["apps/api/src/auth/actor.ts", "apps/api/src/modules/rate-limit.ts", "apps/api/src/modules/audit.ts", "apps/api/src/graphql/limits.ts"] },
    { name: "Database package", area: "packages", role: "Drizzle schema (44 tables), 29 migrations, connection, test harness.", paths: ["packages/database/src/schema/", "packages/database/migrations/"] },
    { name: "GraphQL package", area: "packages", role: "Schema-first SDL (13 files), operations for each app, generated types and typed documents.", paths: ["packages/graphql/schema/", "packages/graphql/operations/", "packages/graphql/src/generated/"] },
    { name: "UI package", area: "packages", role: "Shared React: LessonLayout, RichTextRenderer, ExerciseRenderer, Analysis legend and sentences, theme tokens.", paths: ["packages/ui/src/"] },
    { name: "Config package", area: "packages", role: "Environment validation, title case, shared tsconfig.", paths: ["packages/config/src/env.ts", "packages/config/src/title-case.ts"] },
    { name: "Worker", area: "worker", role: "Polling job runner; GraphQL client; ten job handlers; fake providers for tests.", paths: ["services/python-engine/src/content_engine/worker.py", "services/python-engine/src/content_engine/jobs.py"] },
    { name: "NLP (spaCy)", area: "worker", role: "Vocabulary candidates, dictionary words and phrases, Analysis Mode drafts.", paths: ["services/python-engine/src/content_engine/vocab/nlp.py", "services/python-engine/src/content_engine/dictionary/words.py", "services/python-engine/src/content_engine/analysis/sentences.py"] },
    { name: "LLM tasks", area: "worker", role: "Translation, chunk translation, chunk links, question drafts, dictionary translations through an OpenAI-compatible local server.", paths: ["services/python-engine/src/content_engine/vocab/llm.py", "services/python-engine/src/content_engine/translations/", "services/python-engine/src/content_engine/questions/draft.py"] },
    { name: "Speech", area: "worker", role: "ElevenLabs provider, silent fake provider, word-timing alignment.", paths: ["services/python-engine/src/content_engine/tts/"] },
    { name: "Infrastructure", area: "infra", role: "Compose stack, Dockerfiles, build-cache pruning.", paths: ["infrastructure/docker-compose.yml", "infrastructure/docker/", "infrastructure/docker-prune-cache.sh"] },
  ],

  /* --------------------------------------------------------------- database */
  tables: [
    ["identity.ts", ["sites", "users", "accounts", "sessions", "verification_tokens", "site_memberships", "user_passwords"]],
    ["content.ts", ["resources", "resource_localizations", "resource_revisions", "topics", "revision_topics", "exam_labels", "revision_exam_labels", "resource_relations", "media_assets", "revision_media", "audio_tracks"]],
    ["assessment.ts", ["exercise_sets", "questions", "question_options", "answer_keys", "question_suggestions"]],
    ["lexicon.ts", ["lexical_entries", "lexical_senses", "lexical_sense_revisions", "lexical_examples", "lexical_pronunciations", "lexical_glosses", "lexical_relations", "collection_items", "lexical_annotations", "vocabulary_suggestions"]],
    ["lexical-items.ts", ["lexical_items"]],
    ["translations.ts", ["sentence_translations", "chunk_translations"]],
    ["analysis.ts", ["sentence_analyses"]],
    ["dictionary.ts", ["dictionary_reference", "dictionary_entries", "revision_words", "dictionary_settings", "dictionary_phrases"]],
    ["jobs.ts", ["jobs"]],
    ["audit.ts", ["audit_events"]],
  ],

  /* --------------------------------------------------------------- features */
  features: [
    { name: "Reading lessons, library, levels, topics, search", status: "built", adr: "0003", paths: ["apps/website/app/reading/", "apps/api/src/modules/resources/public.ts"] },
    { name: "Editorial dashboard with invite-only sign-in", status: "built", adr: "0003", paths: ["apps/dashboard/auth.ts", "apps/dashboard/app/(editor)/"] },
    { name: "Voice-overs with read-along (ElevenLabs)", status: "built", adr: "0005", paths: ["apps/api/src/modules/audio/", "apps/website/components/audio-player.tsx"] },
    { name: "Four lesson parts and publish checklist", status: "built", adr: "0006", paths: ["apps/api/src/modules/resources/checklist.ts"] },
    { name: "Vocabulary suggestions (editor only)", status: "built", adr: "0007", paths: ["apps/api/src/modules/lexicon/suggestions.ts"] },
    { name: "IELTS questions, AI drafts, grading", status: "built", adr: "0008", paths: ["apps/api/src/modules/assessment/"] },
    { name: "Sentence translations vi / fr / de", status: "built", adr: "0009", paths: ["apps/api/src/modules/translations/service.ts"] },
    { name: "Lexical vocabulary from editor sheets", status: "built", adr: "0011", paths: ["apps/api/src/modules/lexical-items/sheet.ts"] },
    { name: "Lesson from three files", status: "built", adr: "0012", paths: ["apps/dashboard/lib/script-file.ts", "apps/dashboard/lib/question-file.ts"] },
    { name: "Downloads (PDF / Word) and Download tab", status: "built", adr: "0013", paths: ["apps/api/src/modules/downloads/", "apps/website/components/download-panel.tsx"] },
    { name: "Quick dictionary data, Dictionary page", status: "built", adr: "0014, 0016", paths: ["apps/api/src/modules/dictionary/", "apps/website/app/dictionary/page.tsx"] },
    { name: "Quick dictionary card on the article", status: "off", adr: "0014", paths: ["apps/website/components/quick-dictionary.tsx (quickDictionary prop = false)"] },
    { name: "Lexical vocabulary sounds", status: "built", adr: "0015", paths: ["apps/api/src/modules/dictionary/service.ts"] },
    { name: "Licences and credits page", status: "built", adr: "0017", paths: ["apps/website/app/credits/page.tsx"] },
    { name: "Dictionary phrases", status: "built", adr: "0018", paths: ["services/python-engine/src/content_engine/dictionary/words.py"] },
    { name: "Analysis Mode (SVOCA + clauses)", status: "built", adr: "0019", paths: ["apps/api/src/modules/analysis/", "apps/website/components/analysis-marks.tsx"] },
    { name: "Word links between sentence and translation", status: "removed", adr: "0020", paths: ["superseded by ADR 0021 / 0022"] },
    { name: "Chunk-by-chunk translations (vi)", status: "built", adr: "0021", paths: ["apps/api/src/modules/translations/chunks.ts", "apps/website/components/chunk-blocks.tsx"] },
    { name: "Chunk links with Analysis colours", status: "built", adr: "0022", paths: ["apps/api/src/modules/translations/chunk-links.ts", "apps/website/components/translation-links.ts"] },
    { name: "Themes: Lavender and Planner", status: "built", adr: "—", paths: ["apps/website/app/globals.css", "apps/website/lib/theme.ts"] },
    { name: "Chunk-by-chunk translations fr / de", status: "planned", adr: "0021", paths: ["CHUNK_LOCALES in chunks.ts"] },
    { name: "Listening lessons (Phase 3)", status: "planned", adr: "—", paths: ["dashboard nav: 'Listening Studio · Soon'"] },
    { name: "Question Bank, Blog", status: "planned", adr: "—", paths: ["dashboard nav: 'Soon'"] },
    { name: "Learner accounts and progress (Phase 5)", status: "planned", adr: "—", paths: ["docs/ROADMAP.md"] },
    { name: "Object storage for media (R2 / S3)", status: "planned", adr: "—", paths: ["apps/api/src/modules/media/storage.ts"] },
    { name: "Two-step sign-in for editors", status: "planned", adr: "0003", paths: ["apps/dashboard/auth.ts"] },
  ],

  /* ------------------------------------------------- debt, risks, recommendations */
  risks: [
    { id: "R1", severity: "high", kind: "Delivery", title: "Almost nothing is on main", detail: "main holds only commit 24fd917 (Phase 0). 104 commits sit on a stack of 55 local feature branches, merged into each other but never into main.", evidence: "git rev-list --count main..HEAD", fix: "Review and merge the stack into main in order, starting from the oldest branch; then work in short branches off main." },
    { id: "R2", severity: "high", kind: "Data", title: "Browser tests share the development database", detail: "pnpm e2e:stack runs the same compose project and volume. Test lessons appear in the public library, and stand-in data (fake audio, '[VI]' translations) has to be tracked and replaced.", evidence: "package.json e2e:stack; dictionary_entries.audio_provider", fix: "Give the e2e stack its own compose project and database volume." },
    { id: "R3", severity: "medium", kind: "Storage", title: "Media lives on a local Docker volume", detail: "The only storage driver serves files from the API process. Replaced voice files are never deleted (about 1,456 word files for about 722 in use).", evidence: "apps/api/src/modules/media/storage.ts", fix: "Add the S3-compatible driver (R2) and a clean-up job for unreferenced assets." },
    { id: "R4", severity: "medium", kind: "Operations", title: "Local AI is started by hand", detail: "llama-server (Qwen3-14B, CPU, ~9 GB RAM) runs outside Docker; when it is down, AI jobs finish with nothing and the editor must retry.", evidence: "docs/adr/0007-vocabulary-suggestions.md; LLM_BASE_URL in docker-compose.yml", fix: "Run it as a supervised service, or use a hosted model with a usage limit." },
    { id: "R5", severity: "medium", kind: "Scalability", title: "Per-process state in the API", detail: "Rate limits and the download cache (60 files) live in one process's memory, so more API replicas would not share them.", evidence: "apps/api/src/modules/rate-limit.ts; apps/api/src/modules/downloads/handler.ts", fix: "Move both to PostgreSQL or Redis before running more than one API replica." },
    { id: "R6", severity: "medium", kind: "Throughput", title: "One worker, one job at a time", detail: "The worker polls every 3 s and runs jobs in turn; a long translation blocks voicing and analysis.", evidence: "services/python-engine/src/content_engine/worker.py", fix: "Run a second worker for fast jobs, or split job types across workers (the claim already supports it)." },
    { id: "R7", severity: "medium", kind: "Legal", title: "Commercial use not yet cleared", detail: "ElevenLabs needs a paid plan for commercial audio; the Qwen3 model licence and the credits need a lawyer's check.", evidence: "docs/adr/0017-licences-and-credits.md", fix: "Do the three pre-launch checks in ADR 0017." },
    { id: "R8", severity: "medium", kind: "Security", title: "Two-step sign-in not built", detail: "Editors sign in with an email link, Google or a password only.", evidence: "apps/dashboard/auth.ts", fix: "Add a second factor for editors before going public." },
    { id: "R9", severity: "low", kind: "Quality", title: "spaCy small model drafts are often wrong on O/C/A", detail: "Analysis drafts need an editor's check, which costs time per lesson.", evidence: "docs/adr/0019-analysis-mode.md", fix: "Try en_core_web_trf (bigger image) or LLM-assisted drafts, measured on approved sentences." },
    { id: "R10", severity: "low", kind: "Code", title: "Switched-off code paths", detail: "The Quick dictionary card stays in the code behind a prop set to false; the Chunk by chunk mode loses bold marks.", evidence: "apps/website/components/reading-experience.tsx; docs/adr/0021-chunk-translations.md", fix: "Decide to keep or remove the card and the Chunk by chunk mode." },
    { id: "R11", severity: "low", kind: "Data", title: "One meaning per dictionary word", detail: "Each Quick dictionary entry has one meaning site-wide, chosen from Wiktionary.", evidence: "docs/adr/0014-quick-dictionary.md", fix: "Keep editor corrections; consider sense choice per lesson later." },
  ],

  recommendations: [
    { priority: 1, title: "Merge the branch stack into main", why: "Everything since Phase 0 exists only on feature branches (R1).", effort: "S–M" },
    { priority: 2, title: "Separate the e2e database", why: "Stops test lessons and stand-ins leaking into development data (R2).", effort: "S" },
    { priority: 3, title: "Clear commercial use (ElevenLabs plan, Qwen3 licence, lawyer)", why: "Needed before launch (R7).", effort: "S" },
    { priority: 4, title: "Add object storage + asset clean-up", why: "Production media and disk growth (R3).", effort: "M" },
    { priority: 5, title: "Supervise or host the LLM", why: "AI jobs silently do nothing when it is down (R4).", effort: "M" },
    { priority: 6, title: "Shared state for rate limits and downloads", why: "Required for more than one API replica (R5).", effort: "M" },
    { priority: 7, title: "Second worker / job routing", why: "Long AI jobs block others (R6).", effort: "S" },
    { priority: 8, title: "Two-step sign-in for editors", why: "Security before going public (R8).", effort: "M" },
  ],
};
