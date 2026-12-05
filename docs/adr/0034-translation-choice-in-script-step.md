# ADR 0034: Translation languages chosen, and made, in the Script step

- Status: accepted (changes ADR 0033: where and when the work starts, its order, and the languages); what starts
  it and its order changed in ADR 0035 (an Apply button; translations first)
- Date: 2026-12-05

## Context

ADR 0033 started a reading's Vietnamese translation, Analysis Mode and chunk translation when the Publish step
opened. The owner wants the translation to belong to the script: chosen and made in Step 1, right under the script
file box, in whichever languages an admin picks (Vietnamese, French, German), each with its chunk-by-chunk
translation.

## Decision

- **A Translation section in Step 1**, right under the script file box (on the New reading page too): one checkbox
  per language, Vietnamese ticked by default. The choice is stored on the revision (`translation_locales`, a subset
  of vi, fr, de; copied into a new draft) and saved with the script.
- **Saving the script (or the choice) starts the work**, as does creating a reading or Auto Create Lesson writing
  one. Order, one step at a time with the pause of ADR 0033 after each: Analysis Mode → each chosen language's
  sentence translation → each language's chunk-by-chunk translation and its chunk links. A step with nothing
  missing is skipped.
- **A save while the work is under way:** steps still waiting their turn were made for the old script, so they're
  dropped (marked failed, "Replaced: the script changed"). If a step is running, the revision is flagged
  (`preparation_restart`) and the work starts again from the first step once it's done.
- **Chunk translations in every chosen language** (they were Vietnamese only); the worker already knew all three.
- **Progress and "Review and edit" live in Step 1**, under the choice: one row per step, the one under way marked,
  with its countdown during a pause. The Publish step keeps one line ("Translation & grammar: ✓ All done" or which
  step is being made), publishing still waits while any of it is being made, and the voice-over opens after the last
  pause.
- Opening the Publish step no longer starts anything (`startPreparation` is gone). Try again stays.
- Unticking a language stops new work in it; what was already made stays in the draft (and is published).

## Consequences

- The local AI works while the editor is still in Step 1 (but one step at a time, with pauses).
- Each extra language adds two AI steps and two pauses (translation, then chunks and links): three languages take
  about 9 pauses of 3 minutes, plus the work.
- Removing an unticked language's translations is left to the review panels; nothing is deleted automatically.
