# ADR 0030: Making a reading step by step

- Status: accepted; amended 2026-12-04: the voice-over is part of Publish (four steps)
- Date: 2026-12-04

## Context

Editors make each reading from two Word files: a **script file** (the title, a one-line summary — often a question —
and paragraphs lettered A, B, C…) and a **vocabulary file** (sections for vocabulary, phrases and collocations,
idioms, useful structures and paraphrase pairs; each entry with its part of speech, pronunciation, Vietnamese
meaning, definition, usage, examples with translations, synonyms and notes). The old New lesson page showed every
part at once and started a paid voice-over before anyone had checked the text. Real files also didn't read well:
their entries aren't numbered and their paragraph letters are bold.

## Decision

- **Four steps, one at a time:** 1 Script → 2 Vocabulary → 3 Question bank → 4 Publish. (First five, with the
  voice-over its own step; it's now made inside Publish, last, just before publishing: it reads the final script
  and spends ElevenLabs credits, so it comes once everything else is checked. Old `?step=voice` links open
  Publish.) A row of
  steps at the top says where each stands and opens any of them; Back and Next sit under each step. The current step
  is kept in the address (`?step=vocabulary`), so a reload, or the editor reloading after a save, stays there. Every
  step stays mounted while hidden, so unsaved text keeps its state.
- **New reading = step 1 only.** Choosing the script file fills in the title, the summary and the paragraphs; the
  editor picks the level and topics. "Save and continue" creates the draft and opens step 2. The voice-over and
  questions are no longer chosen there.
- **Vocabulary needs an owner or admin.** Editors add the vocabulary file (or paste it) and can remove items; only
  owners and admins approve them (`vocabulary.approve`). The AI word suggestions (ADR 0007) stay as an optional part
  of the step.
- **The readers understand the real files.** A vocabulary file without numbers starts an item at a line with a part of
  speech in brackets, a pronunciation or a paraphrase pair (in a structures section, any line with a spaced dash); a
  related word under a note ("ambiguity (n) – …") stays part of the note. A script file takes a question under the
  title as the summary and drops bold paragraph letters.
- **Labelled script files** ("Title:", "Topic:", "Summary:", "Level:", then "Passage:" or "Content:") are read by their
  labels, bold or not; a file that labels only some lines keeps an unlabelled first line as the title. **Topic is one
  choice from a dropdown** (grouped by natural science, social science, history) and always follows the file: its
  "Topic:" line matched by name, or empty when the file has none (or names a topic the site doesn't have, which the
  message says). The level fills an empty Level.
- **Reading topics are the 20 topic areas** of academic reading passages: natural science (Animal Behaviour, Biology
  & Evolution, Environment & Ecology, Climate & Weather, Earth Science & Geology, Marine Science, Astronomy & Space,
  Health & Medicine, Materials & Technology, Energy), social science (Psychology, Linguistics & Language, Education,
  Business & Economics, Urban Planning & Architecture, Agriculture & Food, Society & Culture) and history (History of
  Inventions, Archaeology, Art & Cultural History); the group is the topic's description (migration 0032). The three
  starter topics go; drafts using them move to the nearest new topic, and a published lesson keeps its old topic until
  it is published again (published revisions are immutable).
- **Translation and Analysis Mode** are optional extras inside the Publish step.

## Consequences

- Nothing about storage changes: the steps reuse the lesson's existing parts (ADRs 0010–0012), and publishing still
  waits for every required part (the API checks too).
- Editors (not admins) can prepare a whole lesson but need an owner or admin to approve its vocabulary.
- Useful structures and paraphrase pairs are read and approved like the other items; how learners see them is
  unchanged.
