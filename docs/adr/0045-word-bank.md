# 0045 — The common word bank and approved chunks of word details

## Status

Accepted, 2026-12-15. Builds on ADR 0044 (word details).

## Context

Word details (meanings, word family and synonyms with examples) were made only for words from our lessons, in one
long run. Learners searching for everyday words found no details. The editor wants the most common English words
first, and wants the local AI to work in small, approved steps so the computer can cool down.

## Decision

- **The word bank.** `apps/api/assets/word-bank/` holds the New General Service List 1.2 (2,809 words) and the New
  Academic Word List 1.2 (957 words) by Browne, Culligan and Phillips, CC BY-SA 4.0 (credited on /credits and in the
  folder's README). The dashboard's **Add the word bank** adds them to the Quick dictionary from Wiktionary, voices
  the new ones with ElevenLabs and queues their translations. Words already there keep the editor's definition and
  only gain the bank fields: `common_rank` (NGSL rank; NAWL rank + 3000), `common_list` and `common_definition`.
  Words Wiktionary doesn't know are skipped and reported.
- **Most common first.** Word details are made in order of `common_rank` (lesson words without a rank come after),
  and the list's short meaning leads the meanings the AI starts from.
- **Chunks, rests and approval.** One job = one chunk of 10 words. After each chunk the next one waits
  `DETAILS_REST_SECONDS` (default 300). The editor approves 5 or 10 chunks at a time
  (`makeDictionaryDetails(approve: n)`, stored in `dictionary_settings.details_chunks_left`, at most 50); when they
  are used up the run stops and the dashboard shows *Waiting for your approval*. Making details for one word from its
  row is not gated.
- The learner Dictionary's switch becomes *Only voiced words (our lessons and common words)*.

## Consequences

- About 3,700 new words are voiced once (a few tens of thousands of ElevenLabs characters).
- 50 words take about 35 minutes of AI work plus about 25 minutes of rest; the worker's own AI rest (ADR 0028) can add
  a further rest after 5 AI jobs in a row.
- Nothing runs without approval after this change is deployed: an earlier unbounded run stops at its current chunk.
