# ADR 0027: Writing bank

- Status: accepted
- Date: 2026-12-03

## Context

The Writing check (ADR 0026) asks the local language model for a new question, and for its hints, every time a
learner wants one. On this Mac's CPU that's a few seconds for a question and up to a minute for hints, and it keeps
the machine busy and hot. In production the same work would repeat for every learner, although a question and its
hints don't depend on who asks. The owner also wanted questions to be checked by a person before learners see them,
and sample answers for each question.

## Decision

- **A bank of questions per level** (A2, B1, B2, C1), in two new tables: `writing_questions` (text, topic, status
  DRAFT / APPROVED / ARCHIVED, sample answers and their status) and `writing_question_hints` (one row per question
  and language, vi / fr / de, DRAFT or APPROVED). The same question can't be saved twice for a level (compared in
  lower case, without extra spaces or end punctuation).
- **Owners and admins only** (`writing.bank` permission). The dashboard's "Writing Bank" page only appears for them,
  and the API refuses everyone else.
- **The AI drafts, an admin approves** (AGENTS.md §8). An admin picks a level, how many (1–10) and optionally a topic,
  and the worker asks the local model in the background (`writing.questions` job), told the level's latest 30
  questions so it doesn't repeat them. Drafts are approved, edited, rejected (deleted) or archived. Inside an
  **approved** question the admin asks for hints in one language (`writing.hints`) and for natural and academic sample
  answers (`writing.samples`), edits them and approves them. Results for a question whose text changed in the
  meantime are dropped. Making hints or samples again replaces them as a draft until approved again.
- **What learners get.** "Get a random question" picks a random approved question for the level, avoiding those already
  seen on this visit while there are others. The level's approved questions are listed to pick from until one is chosen; then only the question shows, with the "Browse the question list" toggle (always at the top, filled while the list is open) to open it again. A bank question
  comes with its approved hints in the learner's Reading language (shown at once) and its approved sample answers
  (folded away: "try your own first!"). **When a level has no approved questions, the website writes one live** as
  before, and hints without an approved version are also written live. Each level is its own section on the page:
  switching level closes the open hints and shows that level's question, hints, samples and answer (or just its
  question list); switching back finds them as they were.
- **Same model code.** The worker uses the Writing check's own model client (`LlmCorrector`): `question` gained a
  topic and a list to avoid, and there's a new `samples` (about 60–80 words at A2 up to 170–220 at C1). The browser
  tests use the fixed fake through `TRANSLATION_PROVIDER=fake`, so they never call the model.

## Update: auto options and near-duplicates

- **Auto options** (asked by the owner). The "Make questions" form can also ask for hints (any of vi, fr, de) and
  sample answers, and whether to approve them automatically. They're stored on each draft (`auto`) and only acted on
  **when the admin approves the question**, so rejected questions cost no AI time; approving again later doesn't make
  them twice. Auto-approved hints still have to pass the same checks as an admin's edit (ideas and a starter), or they
  stay drafts. Auto approvals are in the audit log. The form remembers the last options in that browser only.
- **Near-duplicates are flagged, not dropped** (the owner's choice, and AGENTS.md §8). Exact repeats are still refused.
  Every new or edited question is compared with every question in its level (any status) and with the rest of its
  batch; one that looks like a rewording is saved with `similarTo` and `similarity`, shown as "⚠️ Looks like …" for the
  admin to judge. The rule (letter trigrams at least 0.6 and content words at least 0.5) was calibrated on reviewed
  pairs: it catches rewordings like "like / enjoy travelling" and "usually / normally eat", keeps "favourite season /
  film" apart, but can't tell a synonym from a new topic ("enjoy most about cooking / travelling" is flagged too).
  That's why it only flags. The worker now gets every question in the level, so it skips exact repeats and asks again.

## Update: our own questions, not real exams

The owner's rule: the bank must not refer to the real IELTS test (or any other exam). The site is commercial and its
questions are its own. The prompts for questions, hints and sample answers (bank and live) tell the model never to
copy or adapt a question from a real or published exam (IELTS, TOEFL, Cambridge or any other), never to name an exam,
band scores or marking, and not to use exam instructions such as "To what extent do you agree or disagree?". What
comes back is checked against one pattern (exam names, band scores, "Task 1/2" and those stock instructions), in the
Python service and again in the API:

- a question that matches is asked again (up to three tries), and never saved;
- hint items that match are left out; sample answers that match are made again;
- an admin's edit or approval that matches is refused with a message saying why.

The pattern catches names and stock wording, not a real exam question reworded with neither. That rests on the
prompt and on the admin's check.

## Update: filters and batch actions

- **Filters.** Each is a tick box with its choice: **Level** (All, A2, B1, B2, C1; All by default; works on every
  tab), and on the Approved tab **No hints in** a language (Vietnamese by default; drafted hints count as made) and
  **No samples**. The language list says how many approved questions at that level miss hints in each, and the
  Samples box how many miss sample answers. Each row shows hints approved and to check per language, sample answers'
  state, and "Being made…" while a job runs.
- **Batch actions.** Tick questions (or "Select all shown") and act on up to 200 at once, in one transaction. On
  the Approved tab there are just two: **Make hints** (in the language chosen under "No hints in") and **Make
  samples**. They only fill gaps (not where hints or samples exist or are being made; redo one on its own page), and
  what they make is approved automatically as it arrives if it passes the same checks as an admin's approval (any
  that fail stay drafts). The To check tab approves or rejects drafts; the Archived tab restores or deletes. Skipped
  questions are counted, never an error. The API also keeps approve-drafts, archive and back-to-drafts batch actions.

## Consequences

- Most learners never wait for the model to write a question or hints, and the Mac does that work once, when an
  admin asks for it. Correcting what a learner writes still uses the model live (it depends on their text).
- Admins must keep each level stocked and check drafts. Until a level has approved questions it behaves as before.
- Questions seen are only remembered for the visit. Remembering them across visits, so a learner never gets the same
  question again, needs learner accounts (planned).
- The worker now asks for 13 job types; the API reads up to 30 from a claim (it used to stop at 10, which would have
  silently skipped the new types).
