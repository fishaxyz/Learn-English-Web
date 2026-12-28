# ADR 0047: Build a sentence

- Status: accepted
- Date: 2026-12-28

## Context

The owner wanted a third Writing mode: learners get key words split by slashes ("Who / greet / new hires / Monday
morning?") and write one full, correct sentence with them. They chose: the name "Build a sentence"; prompts written
by the local AI at the learner's level and topic; checking for mistakes (marked as in Chatting, ADR 0046) and for
every prompt word; 5 prompts a set.

## Decision

- **Website.** A third tab on `/writing` (`?mode=build`). The learner picks a level (A1–C2) and a topic (daily life,
  work, travel, food, study, health, shopping) and gets 5 prompts. Each has its own box, **Check** and **Show
  answer**. Checking says ✅ Correct (no mistakes and every word used) or ❌ Not quite, marks mistakes in red with
  the fix in green ("Why?" folded), lists missing words, and shows a model answer ("One correct answer", or
  "Another way" when the learner's sentence differs from it). The learner can fix the sentence and check again. When
  all 5 have been tried, a score ("4 / 5 correct"). Nothing is stored.
- **Prompts.** `newSentencePrompts(level, topic)` → the writing service's `/build-prompts`: Qwen3-4B writes 8
  prompt/answer pairs in plain labelled lines (ADR 0039), at the level's grammar and length. A pair is kept only when
  the answer uses every prompt word (in any form) and adds only small words (articles, prepositions, helping verbs,
  possessives): no new content words, and the subject is always given. A question's prompt gets its "?". A second
  try fills the set when fewer than 5 are kept; under 3 is `UNAVAILABLE`.
- **Checking.** `checkBuiltSentence(prompt, sentence)` → `/build-check`: the Writing check (all mistakes, capitals
  and punctuation included, since this is a full sentence) plus a word check with spaCy lemmas ("greet" counts as
  greets, greeted, greeting). Only the learner's own words count, so a fix the AI adds can't hide a missing word.
- **Model answers are sent with the prompts.** AGENTS.md keeps answer keys out of public queries for graded
  exercises. These prompts are written on the fly for one learner and never stored, the model answer is a hint (any
  correct sentence counts), and the learner can ask for it at once, so there is no key to protect.
- **Limits.** Prompts share the writing questions' limit (20 a minute), checks the Writing check's (30 a minute).
  Sentences are at most 50 words.

## Consequences

- About 9–18 seconds for a set (two tries at most) and about 4 seconds a check on this Mac.
- Qwen3-4B's prompts need the filter: in a first try it left out subjects ("meet / colleagues / every day" for
  "They meet…") and added new words to answers. The filter drops those; some odd prompts may still get through.
- Not yet: saving sets, a bank of approved prompts, hints for one word at a time.
