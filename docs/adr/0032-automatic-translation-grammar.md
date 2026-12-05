# ADR 0032: Translation and grammar made automatically

- Status: accepted (changes ADRs 0009, 0019 and 0021: their results are approved as they come); when it starts and
  in what order changed in ADR 0033 (from the Publish step, one step at a time)
- Date: 2026-12-05

## Context

A reading's Vietnamese translation (ADR 0009), Analysis Mode (ADR 0019) and chunk-by-chunk translation (ADR 0021)
were three separate "optional extras", each started by its own button and approved sentence by sentence. Editors
found them confusing: the chunks need an approved analysis first, and nothing said so. The owner wants all three
made and approved automatically.

AGENTS.md §8 asks for a person to review AI-made content before learners see it. The owner chose to approve these
automatically, keeping everything editable and marked "Auto-approved", so editors can still check and correct.

## Decision

- **When**: saving a reading's script (and creating one with text, or starting a new draft) queues the Vietnamese
  sentence translation (the local language model) and Analysis Mode (spaCy). When the analysis is done, the chunk
  translations follow, waiting for the sentence translation when one is coming (the model uses it to choose agreeing
  words); the chunk links follow both. Only sentences without one are done, so a script change redoes just what
  changed. An editor correcting a sentence in Analysis Mode gets its chunk translation and links made again.
  (`apps/api/src/modules/translations/prepare.ts`)
- **Approved as they come**: the worker's translations, analyses and chunk translations are stored APPROVED with no
  approver; the API reports them as `autoApproved`, and the dashboard labels them "Auto-approved" (an unsure parse
  "Auto-approved · check", and "Only the ones to check" still finds them). An editor's edit and approval replaces it.
- **Vietnamese only**: other languages can still be translated by hand from the review panels.
- **Publishing waits**: submitting for review and publishing are refused while any of this is queued or running for
  the draft; the dashboard disables the buttons and says why. When the local AI is down the jobs finish with
  nothing: the Publish step says so, offers "Try again" (`prepareAgain`), and publishing is allowed without them.
- **The Publish step**: "Translation & grammar · Automatic" comes first, with three numbered rows (Vietnamese
  translation, Grammar colours, Chunk-by-chunk translation), what each gives learners and "n of m sentences"; the old
  panels sit under "Review and edit (optional)". Then the voice-over, then the publish buttons.
- Sample lessons that the seed publishes straight away, and the API tests, run without it
  (`withoutAutomaticPreparation`, `setAutomaticPreparation`); `test/preparation.test.ts` tests it on.

## Consequences

- Every saved reading costs local-AI time (a few minutes per lesson on the CPU), and publishing waits for it.
- If the worker isn't running at all, the jobs stay queued and publishing waits until it's back.
- Learners may see machine translations and parses nobody has checked; the "Auto-approved" labels are how editors
  find them.
