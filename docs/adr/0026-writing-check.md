# ADR 0026: Writing check

- Status: accepted; correcting moved to Qwen3-4B in ADR 0041 (version 1: free writing, and answers to questions)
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

## Update: two modes

The owner asked for a second mode next to free writing, and chose:

- **Answer a question.** The AI writes a new question each time ("Get a question" / "↻ New question") for the
  level the learner picks (A2–C1; `newWritingQuestion`, 20 a minute; A1 is asked as A2 and C2 as C1). Variety
  comes from a topic and a kind of question (opinion, describe, compare, past experience…) picked at random in
  Python, at a higher temperature; questions take about 3 seconds. The answer may be a few sentences (at most
  80 words). The same call that corrects it also says whether it **answers the question**: YES, PARTLY (on topic
  but misses part of what was asked) or NO (off topic), with one or two sentences of advice, judging ideas, not
  grammar. The natural and academic versions answer the question too. The question isn't stored either; the
  browser sends it back with the answer (at most 300 characters).
- **Hints.** Under each question, folded away, "💡 Need ideas? Show hints": three questions to ask yourself, four
  to six useful words or phrases at the level, and the first words of an answer ending with "..." (never a full
  answer). Asked from the model only the first time a learner opens them (`writingHints(question, level)`, about
  10 seconds, sharing the question rate limit), then kept until the next question.
- **Free writing** stays one sentence (40 words).
- The operation is now `checkWriting(text, question)`; the page has two tabs, remembered in the address
  (`/writing?mode=free`), and each keeps its own text and result when switching. A new question clears the answer.
- About 30–40 seconds for a short answer on this Mac.
- **The correction box (back to the first version).** Mistakes are coloured on the learner's own words by
  category, with "N things to fix", category counts, the corrected text, and a card per mistake (wrong → right and
  why); a click on a mark picks its card. A ruled-paper, red-pen version with margin notes and a teacher's comment
  was tried and taken back at the owner's request; `reviewWriting` still returns a comment the page doesn't show,
  and is only called for answers (for the verdict).
- **Fixes highlighted, explanations on hover.** Each issue also says where its fix sits in the corrected text
  (`fixStart`/`fixEnd`, from ERRANT's side of the edit), so the corrected text highlights every fix in green.
  Hovering over (or focusing) a mistake or a fix pops up a small card with its type, the change and the reason;
  a tap focuses the mark, so phones get the card too. The list of mistake cards under the box was removed at the
  owner's request: each mistake is explained only in its pop-up.

## Update: longer writing and richer hints

- **Up to 300 words in both modes** (free writing is no longer one sentence). On this Mac a 300-word text takes
  several minutes, so the work is split: `checkWriting` marks **one paragraph** (the website sends them in turn and
  the paper fills in as each is done, numbering the marks through the whole text); `reviewWriting` then reads the
  whole text for the teacher's comment and, for an answer, the verdict; `rewriteWriting` writes a paragraph's
  natural and academic versions **only when the learner presses its button** ("Better versions"). The writing rate
  limit is 30 a minute, enough for a few paragraphs, a review and some rewrites.
- **Hints** now give three ideas, 8–10 useful words and phrases a little above the level, three or four
  impressive sentence structures that suit the question (conditionals, cleft sentences, inversion, contrast…, each
  with an example), and a starter, all **translated into the learner's Reading language** (vi, fr or de;
  Vietnamese by default). They take up to a minute on this Mac.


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
