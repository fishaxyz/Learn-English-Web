# ADR 0041: The Writing check corrects with Qwen3-4B

- Status: accepted (changes ADR 0026: which model corrects)
- Date: 2026-12-05

## Context

The Writing check (ADR 0026) asks the local language model three things: correct the text (`/check`), review it
(the comment, and in "Answer a question" whether the answer answers it), and rewrite it (natural and academic). All
three used Qwen3-14B. The owner wanted the correcting done by Qwen3-4B-Instruct-2507, the lighter model that already
runs for chunk translations (ADR 0038), so it needs less of the computer, and is far cheaper to keep running for
learners once the site is live.

Measured before deciding (2026-12-05, the real check: model + ERRANT + word list; 26 sentences with 27 known learner
mistakes, 6 correct sentences, 6 question answers; one run each):

| | Qwen3-14B | Qwen3-4B |
|---|---|---|
| Mistakes fixed correctly (of 27) | 26 | 22 |
| Missed | 0 | 2 ("many informations", "make a research") |
| Wrong fixes | 1 ("do a research") | 3 ("since five years ago", "many advice", "explained the rules" losing "me") |
| Wrong or misleading explanations | 1 + 1 misleading | about 4 |
| Changes to the 6 correct sentences | 0 | 0 |
| Yes / Partly / No verdicts right (of 6) | 4 (stricter) | 6 |

The owner chose the 4B for correcting, knowing it catches fewer mistakes and sometimes explains them wrongly.

## Decision

- **Correcting (`/check`) uses Qwen3-4B-Instruct-2507**: the writing service's `CORRECT_LLM_BASE_URL` and
  `CORRECT_LLM_MODEL` (Compose defaults: the second llama-server on port 8401, `qwen3-4b-2507`). Same prompt, same
  JSON schema: the 4B filled it correctly in every test run.
- **Everything else keeps the main model** (`LLM_BASE_URL`, Qwen3-14B): the review and its verdict, the rewrites,
  new questions and hints.
- **Switching back** is a setting: set `CORRECT_LLM_BASE_URL` to empty and correcting uses the main model again.
- If the 4B server isn't running, checks answer "unavailable" (as for the 14B before); there's no automatic fallback.
- Browser tests are unchanged: they use `WRITING_PROVIDER=fake`.

## Consequences

- Correcting is lighter on the computer, and the 4B (about 3–4 GB of memory) can later run on an ordinary server.
- Learners will see more missed mistakes and some wrong fixes or rules than with the 14B (see the table).
- Both llama-servers are needed for the Writing check now: 8401 to correct, 8400 for the rest.
