# ADR 0042: Speaking: a question bank with natural and academic sample answers

- Status: accepted
- Date: 2026-12-06

## Context

The owner wanted a Speaking part, built like Writing to start with: a question bank in the CMS that the local AI
fills and an admin approves, each question with two sample answers (natural and academic), and a learner page. The
owner chose Qwen3-4B for it (the lighter model, ADR 0038), questions by **level and part**, and, for now, **only the
question and its sample answers** for learners: no recording, no hints, no feedback on what they say.

## Decision

- **A bank by level (A2–C1) and part**, in `speaking_questions`:
  - Part 1: short everyday questions about the learner;
  - Part 2: a "Describe…" card with three or four prompts ("You should say: …"), stored in `prompts`;
  - Part 3: a discussion question about a wider issue.
  The same question can't be saved twice for a level and part. Nothing names a real exam (the writing bank's rule and
  pattern, ADR 0027).
- **Owners and admins only** (`speaking.bank`): the CMS's "Speaking Bank" page (under Writing Bank) and the API.
- **The AI drafts, an admin approves.** The admin picks a level, a part, how many (1–10) and optionally a topic; the
  worker's `speaking.questions` job asks the model one question at a time, told the level and part's latest 30 to avoid,
  skipping exact repeats. Drafts are edited (text, a card's prompts, topic), approved, rejected (deleted) or archived.
  An approved question gets natural and academic sample answers from `speaking.samples` (spoken English: Part 1 a few
  sentences, Part 2 a one- to two-minute talk, Part 3 a reasoned answer; shorter at A2, longer at C1), which the admin
  edits and approves. "Make the sample answers when a question is approved" (and optionally "approve them
  automatically") is chosen with the questions, so rejected questions cost no AI time.
- **Qwen3-4B, plain labelled answers.** The jobs use the second llama-server (port 8401, the chunk model's,
  `CHUNK_LLM_BASE_URL`). The model answers in labelled lines (`QUESTION:`, `PROMPTS:` with one per line, `NATURAL:`,
  `NATURAL NOTE:`, `ACADEMIC:`, `ACADEMIC NOTE:`), read by `content_engine/speaking/bank.py`; a reply that can't be read
  or names an exam is asked for again (three tries). Both jobs are AI work and take the worker's rests (ADR 0028).
  Checked live: four questions and a pair of sample answers in about 25 seconds on the Mac's CPU.
- **Learners** (`/speaking`, in the site's menu): choose a level and a part, get a random approved question (not one
  seen on this visit while there are others) or browse the list, read the question (and a Part 2 card's prompts, with a
  tip on how long to talk), then "Show sample answers": natural and academic side by side, each with its note and
  🔊 Listen (the browser's own English voice; no audio is made or stored). Only approved questions and approved samples
  are shown.
- Browser tests use a fixed fake through `TRANSLATION_PROVIDER=fake`, so no model is called.

## Consequences

- Not built yet (left for later, as the owner chose): recording an answer, feedback on it (needs speech-to-text),
  hints, near-duplicate flags and batch actions (the writing bank has both).
- Qwen3-4B must be running (port 8401) to make questions or samples; otherwise the job fails and the page says so.
- The academic sample can come out a little shorter than asked; the admin checks every one before approving.

## Update (2026-12-06): three sets of sample answers

The owner asked for three different sample answers per question, with a button to switch between them.

- `speaking_questions.samples` is now a list of up to three sets (`SPEAKING_SAMPLE_SETS`), each a natural and an
  academic answer with their notes; migration 0037 turned any single set into a list of one. The sets are approved
  together (`approveSpeakingSamples` takes one to three).
- The `speaking.samples` job (`sets: 3`) writes the sets one after another; from the second on, Qwen3-4B is shown the
  answers already written and asked for clearly different ones (other ideas, examples and wording), a little warmer
  (temperature 0.8). Checked live: three clearly different B1 sets ("hiking by a lake", "a lazy day at home", "frisbee
  in the park") in about 25 seconds.
- CMS: "Sample 1 / 2 / 3" tabs, each with its natural and academic answer; "✓ Approve all 3 sets".
- Learners: "Sample 1 of 3" and "🔄 Another sample", which goes through the sets and back to the first (and stops a
  sample being read aloud).

## Update (2026-12-06): sample answers read aloud

The owner asked for a voice-over of the sample answers, made with "Make voice…" for all three sets, choosing the
voice with the same panel as a reading's voice-over.

- **"🎙 Make voice…"** in a question's sample answers opens the reading voice picker (filter woman/man and US/UK,
  hear a sample, see the ElevenLabs characters and what's left this month). **One voice** reads every saved answer,
  all three sets' natural and academic (six files); choosing another voice replaces the choice. The cost is confirmed
  before anything is made, as for a reading. Making it again replaces the question's voice.
- **The `speaking.voice` job** (not local-AI work, so no rests) reads each answer with ElevenLabs Multilingual v2 and
  uploads one file each to `<site>/speaking/`; the API registers them as media assets and keeps the question's
  `voice` (migration 0038): the voice, and per answer its set, kind, asset, duration and a sha256 of the text it read.
- **Stale files.** An answer edited after it was read no longer matches its file: admins see "Edited since it was
  read: make the voice again", and learners don't get that file (they hear the browser voice for it instead).
- **Admins** hear each answer in the CMS (short-lived links). **Learners'** 🔊 Listen plays the recording on a lasting
  link (`/media/words/<asset>`, served while the question and its samples are approved), and falls back to the
  browser's own voice when an answer has no recording.

## Update (2026-12-06): translations of the sample answers

The owner asked for each sample-answer set to be translatable, with Qwen3-4B, from a button, shown to learners at
once (no approval step), still editable by admins.

- **"🌐 Translate…"** in a question's sample answers: tick Vietnamese, French and/or German (Vietnamese by default).
  The `speaking.translate` job (local-AI work, so it takes the rests) has Qwen3-4B translate every saved answer (all
  sets, natural and academic) into each language, one request each, answering with the translation only (a label or
  quotes it adds are taken off). Checked live: natural Vietnamese and French that keep each answer's tone, about three
  seconds an answer.
- Stored in `speaking_questions.translations` (migration 0039): per answer and language, the text and a sha256 of
  the English it translates. Translating again replaces those languages' translations. An admin can correct any
  translation under its answer (Save); it then belongs to the answer as it reads now.
- **Stale translations.** An answer edited after it was translated: admins see "The answer changed since: translate it
  again", and learners don't get that translation.
- **Learners**: "🌐 Show translation (Vietnamese)" beside "Sample 1 of 3" shows each answer's translation under it, in
  the language and translation colour from Reading settings; it stays on while they switch samples. The button only
  shows when the question has translations in that language.

## Update (2026-12-06): translations on Qwen3-14B

The owner wanted to test the sample answers' translations on the same model as a reading's sentence translations, so
`speaking.translate` now uses the main model (Qwen3-14B, `LLM_BASE_URL`, port 8400). Questions and sample answers
stay on Qwen3-4B. Same prompt; checked live (natural Vietnamese), but slower: about 27 seconds for one Part 1 answer
against about 3 on the 4B, so six answers in three languages can take several minutes.

## Update (2026-12-06): watching a task

Each speaking task (questions, sample answers, voice, translations) now shows where it has got to in the CMS: waiting
in line (how many jobs ahead) or while the local AI rests, working (`done` of `total` steps, time so far, an estimate of
what's left, and which model), trying again, failed (and why), or done (shown for five minutes). The worker reports
progress through `renewJobLease(…, done, total)` between steps; `jobs` gains `started_at` (set on each claim),
`progress_done` and `progress_total` (migration 0040). The API exposes it as `SpeakingTask` (`samplesTask`,
`voiceTask`, `translateTask` on a question, `task` on the overview). Time estimates per step are rough figures from
this Mac's CPU and are replaced by the measured pace once the first step is done.

## Update (2026-12-06): everything on Qwen3-14B

The owner moved the rest of the speaking bank to the main model too: questions and sample answers are now written by
Qwen3-14B (`LLM_BASE_URL`, port 8400), like the translations, so the bank no longer needs Qwen3-4B. Same prompts and
labelled-line answers; checked live (a good Part 2 card and natural/academic answers). Much slower on this Mac's CPU:
about 20 seconds per question and 90–100 seconds per Part 2 sample set (so about 5 minutes for three sets), against
about 25 seconds for all three sets on the 4B. The CMS's time estimates use these figures.

## Update (2026-12-06): more varied sample sets

The three sets read too much alike (the same approach, openings and ideas), so a learner met few new expressions.
Each set now gets, from shuffled pools (the same order for every set of a question):
- an angle: for parts 1 and 2 a story, then and now, a light-hearted view, the practical routine, or the people
  involved; for part 3 agreeing, "it depends", disagreeing, the future, or solutions;
- a kind of language to show off (phrasal verbs and collocations, idioms and description, topic words, giving and
  softening opinions, comparing and change over time), at least five expressions of it per answer;
- a stance: the first set answers freely, the second must take another side, the third a balanced view.
The model first writes a `POSITION:` line (what the answers argue, and their ideas); later sets get those lines and
the earlier answers' openings, and must not repeat them. The note under each answer now lists its useful expressions,
in quotes, for learners. Checked live on Qwen3-14B: three sets with three positions and different stories, about 50
seconds a set for part 1.

## Update (2026-12-06): per-set status, and making one set again

Each set of sample answers shows, on its tab and above its answers, whether its two answers have a voice-over and
which languages they're translated into (done, out of date, or not made). "Make again…" offers all the sets or only
the set on screen: `generateSpeakingSamples(…, set)` asks the worker for that one set (payload `sets: 1`, `set`, and
the other sets' answers as `earlier`, so it comes out different), and only that set is replaced. Either way the
remade sets lose their voice files and translations (they read other words), and the samples go back to draft.
The CMS also stopped resetting the shown set and unsaved edits on every refresh while a task runs: it compares the
samples by content, not by object.

## Update (2026-12-06): uploaded question packs, and hints

Beside "Use the local AI", admins can upload a question pack (.txt or .docx; a Word file saved under a .txt name is
read as Word). Each question is `[Question N] - …`, then `[Hints]:` (Ideas to think about / You could start with /
Useful words and phrases / Impressive sentence structures, with translations after " – ") and up to three
`[Samples N]:` with `[Natural]:` and `[Academic]:` answers; a part 2 card's prompts are bullet lines before the hints.
The CMS reads the file in the browser (`lib/speaking-pack.ts`), guesses the level and part from the file name (IELTS
band 4–5 → B1, 5.5–6.5 → B2, 7+ → C1; "Part1"), shows it for a check, and `importSpeakingQuestions` adds the
questions as drafts (up to 50; repeats and exam names skipped and listed). Their samples are the admin's own, so
they're saved approved: approving the question makes it live with them, and no AI job is queued.
Questions gain `hints` (jsonb, migration 0041), editable in the CMS as text in the pack's format
(`updateSpeakingHints`), and learners get a "💡 Show hints" button on the Speaking page. AI-made questions have no
hints.

## Update (2026-12-06): learners record their answer

Each question on the learner page has "🎙 Record your answer": the browser's microphone (MediaRecorder) records up to
1 minute for part 1, 2 for part 3 and 2½ for part 2, then the learner plays it back and can record again. The
recording stays in the browser as a blob URL: nothing is uploaded or kept, and it's dropped when they leave the
question. Browsers only allow the microphone on HTTPS (or localhost), so production must be served over HTTPS.

## Update (2026-12-10): learners build their own answer with AI help

A third tab, "✍️ Build your answer", lets a learner write their ideas line by line (up to 12 lines, 300 characters
each) and ask for a finished answer. `buildSpeakingAnswer(questionId, ideas)` (approved questions only, 20 a minute
per learner) sends the ideas with the question's text, card, level and part to the Writing service's
`POST /speaking-answer`, which asks Qwen3-4B-Instruct-2507 (the correcting model, port 8401; the main model when it
isn't set) for one answer at the question's level that keeps the learner's ideas, plus what it changed in their
words and one tip. It takes about 10–15 seconds; nothing is stored.
