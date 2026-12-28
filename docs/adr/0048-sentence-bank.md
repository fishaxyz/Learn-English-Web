# ADR 0048: The sentence bank, and Build a sentence one at a time

- Status: accepted (changes ADR 0047: where prompts come from, and how learners go through them)
- Date: 2026-12-28

## Context

Build a sentence (ADR 0047) had the local AI write 5 prompts live for each learner, shown together. The owner wanted
prompts made and checked in the admin dashboard, and learners to get random ones, one at a time. They chose: the AI
drafts and an admin approves (like the Writing and Speaking banks); when the bank has none for a level and topic,
the AI writes them live as before; practice goes on without end, with a running score.

## Decision

- **A new table, `sentence_prompts`**: level (A1–C2), topic (daily-life, work, travel, food, study, health,
  shopping), prompt, model answer, status DRAFT / APPROVED / ARCHIVED, who decided and when. The same prompt can't
  be saved twice for a level (compared without case, spacing or end punctuation).
- **Dashboard: "Sentence Bank"** (owners and admins, `writing.bank` permission). An admin picks a level, a topic and
  how many (1–20); the worker writes them in the background (`writing.sentences` job) with the **main model**
  (Qwen3-14B): quality matters more than speed for content that is checked and kept, and the worker's AI rests (ADR
  0028) apply. The job gets every prompt the level has, so repeats are skipped (the model is shown the latest 30).
  The same filter as live prompts keeps only usable ones (ADR 0047). Drafts are edited (prompt, answer, topic),
  approved, rejected (deleted) or archived, one at a time or many with tick boxes. The page checks every few seconds
  while the AI works and shows how many are approved per level.
- **Learners.** `newSentencePrompts(level, topic, exclude)` returns up to 5 random approved prompts for the level and
  topic, leaving out those already practised on this visit while there are others; when all have been seen they
  come round again. The topic is optional: the page starts on **All**, which mixes every topic at random (without
  a topic the bank query has no topic filter). With none approved, Qwen3-4B writes 5 live (`id` null, marked
  "Written just now by our AI"); for All it picks a random topic each time it is asked.
  The page shows **one prompt at a time**: Check, Show answer, then Next (Skip before trying). It keeps a few
  prompts waiting and fetches more in the background, so Next is quick. The running score counts each prompt once:
  tried when first checked, right when first got right ("Score: 7 / 9 correct"). Changing level or topic starts
  with those on the next Start. Nothing is stored.

## Consequences

- With an approved bank, learners wait only for checking (about 4 seconds), not for prompts.
- Live prompts are still Qwen3-4B's, and still filtered; bank prompts have been read by a person.
- Not yet: a learner's history across visits, hints, or showing how many prompts a level and topic have.
