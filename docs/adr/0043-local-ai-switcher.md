# ADR 0043: Switching the local AI models from the dashboard

Date: 2026-12-10. Status: accepted.

## Context

The AI runs on this Mac as two llama-servers (ADR 0007, 0038): the main model on port 8400 (`LLM_BASE_URL`: Speaking,
Writing, vocabulary, the dictionary, Auto Create Lesson) and the small one on 8401 (`CHUNK_LLM_BASE_URL`,
`CORRECT_LLM_BASE_URL`: chunk translations, Writing corrections, Speaking "Build your answer"). To compare models
(Qwen3-14B, Qwen3-4B-Instruct-2507, Qwen3-4B) the owner stopped and started them by hand in Terminal. The apps run in
Docker, and a container can't start programs on the Mac.

## Decision

- **A small switcher on the Mac** (`infrastructure/local-ai/switch.py`, `pnpm ai`; Python standard library only)
  listens on 127.0.0.1:8399. It starts and stops the llama-servers with the project's usual settings, and can
  download a listed model into `~/models`. A request only names a place (`main`/`small`) and a model id from its
  list: no path, URL or option from a request reaches a command. Every call but `/health` needs
  `LOCAL_AI_SWITCH_TOKEN` (in `.env`, shared with the API).
- **The ports stay fixed**, so nothing else changes: any model can go in either place. llama-server answers whatever
  model name a request asks for, so the worker's `LLM_MODEL=qwen3-14b` still works with a 4B there. All the apps'
  calls already turn Qwen3's thinking mode off, so the original Qwen3-4B (a thinking model) works too.
- **The API owns the check** (AGENTS.md §3): `localAi`, `switchLocalModel` and `downloadLocalModel` (permission
  `local-ai.manage`: owners and admins) ask the switcher at `LOCAL_AI_SWITCH_URL`
  (`http://host.docker.internal:8399`); UNAVAILABLE when it isn't running. Nothing is stored in the database.
- **The dashboard's "Local AI models" page** (AI tools) shows both places: what runs, Ready / Loading (with the time)
  / Stopping / Off / Failed (with the end of llama-server's output), and each model with "Use here" or "Download",
  plus "Turn off". It asks again every 2 s while something loads, otherwise every 10 s.
- The last choice is kept in `~/.english-ai/state.json`, and `pnpm ai` starts it again next time. Stopping the
  switcher stops the models it started. Models started by hand are shown ("started by hand") and can be switched off.
  Logs: `~/.english-ai/logs/main.log`, `small.log`.

## Consequences

- Starting the project is two Terminal tabs instead of three (docs/start-local.md).
- Switching stops the model that was there: an AI job it was doing fails and is retried.
- Measured here: the 14B loads in about 23 s, Qwen3-4B-Instruct-2507 in about 7 s.
- The switcher is for this Mac (development). A server would run the models as services instead.
