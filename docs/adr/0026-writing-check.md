# ADR 0026: Writing check

- Status: accepted (version 1: one sentence)
- Date: 2026-12-02

## Context

Learners want to check what they write, like Grammarly, but on a learning site: each mistake explained, and better
ways to say the sentence. The owner chose three steps: v1 one sentence (grammar and word choice, then a natural
and an academic version), v2 short passages, v3 an IELTS-style practice score. English only for now. The site will
be commercial, so every part must allow commercial use.

Options looked at: Harper (Apache-2.0, in the browser), LanguageTool (LGPL-2.1, Java server), the local Qwen3-14B
(Apache-2.0) with spaCy (MIT), Grammarly's CoEdIT model (CC BY-NC 4.0: not allowed commercially) and GECToR models
(mixed or unclear licences). The owner chose Qwen3 with spaCy, without Harper or LanguageTool.

## Decision

- **Who does what.** The local language model (Qwen3-14B, ADR 0007) rewrites the sentence with as few changes as
  possible, says why for each change, and writes a natural and an academic version, as JSON that follows a schema
  (llama.cpp turns it into a grammar, thinking off). It's never trusted with positions: **ERRANT** (MIT, built on
  spaCy) compares the learner's words with the corrected ones and gives each change its exact place and type (verb
  tense, article, preposition…). Words no English word list knows (wordfreq) are flagged as "Check the spelling"
  even when the model missed them, with no guessed fix.
- **Categories.** Grammar, Word choice (a noun, verb, adjective, adverb or wording replaced), Spelling (spelling,
  capitals) and Punctuation. A word added or taken away is named by what it is ("Extra preposition"), using a fixed
  list for small words because spaCy misreads them in broken sentences.
- **Where it runs.** A small HTTP service, `writing`, from the worker's image (`content-engine-writing`). Only the
  API calls it, inside Docker, with no port on the host. It isn't a queued job: a learner waits for one sentence,
  and nothing needs to be stored. The API owns the public operation `checkSentence(text)`: at most 40 words, 10
  checks a minute per visitor, `UNAVAILABLE` (a new error code) when the service or the model is down.
- **Privacy.** Nothing is stored and sentences are never logged (only timings and counts).
- **Website.** `/writing`, in the main menu: a box with a word count and examples; the result marks each mistake on
  the learner's own words by colour, explains it in a card, shows the corrected sentence, and the two versions with
  their notes. Positions count Unicode code points (AGENTS.md §5.2). The browser's own spell check stays on.
- **Tests.** `WRITING_PROVIDER=fake` gives fixed corrections for a few known mistakes; `pnpm e2e:stack` uses it, so
  browser tests never call the model. ERRANT runs for real in tests.

## Consequences

- **Slow on this Mac.** The model runs on the CPU (Metal crashes on macOS 13.4, ADR 0007): about 20–40 seconds a
  sentence, so the page shows a counter. With the GPU, or a smaller model (Qwen3-8B), it would be several times
  faster; that's to measure before v2.
- **Going live** needs a server for the model (with a GPU) or a paid AI service (which would send learners' text
  out: a privacy notice first). Without a model, the page says the check is unavailable.
- **Quality** depends on the model. Before v2, build our own test set of learner sentences with known mistakes
  (most public ones are licensed for research only) and measure.
- **v2 (short passages)** reuses this check sentence by sentence and adds passage feedback (linking words,
  repetition, sentence variety). **v3 (IELTS-style score)** uses the four public criteria, needs essays marked by a
  qualified teacher to check the scores, and must be called an unofficial practice estimate ("IELTS" is a trademark).
