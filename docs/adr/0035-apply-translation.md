# ADR 0035: "Apply" starts the translation, translations before Analysis Mode

- Status: accepted (changes ADR 0034: what starts the work, and its order)
- Date: 2026-12-05

## Context

ADR 0034 started a reading's translation and grammar on every save of the script, Analysis Mode first. The owner
wants the editor to start it on purpose, once the script file is in and the languages are chosen, and the
translation to come first.

## Decision

- **An "Apply" button** in the Script step's Translation section (`applyTranslation`): it keeps the chosen languages
  and starts the work on the saved script. An unsaved script is saved first. On the New reading page, Apply saves the
  lesson as a draft, starts the work and opens the lesson's Script step to watch it.
- **Order:** each chosen language's sentence translation → Analysis Mode → each language's chunk-by-chunk
  translation and chunk links. One step at a time, with the pause after each (ADR 0033).
- **Nothing starts by itself:** saving the script, creating a reading and Auto Create Lesson start nothing. If the
  work is under way when the script is saved, it carries on for the new script (waiting steps dropped, a running one
  finished first, ADR 0034). Pressing Apply again with other languages makes only what's missing.
- `Preparation.started` says whether Apply was pressed for the draft; until then the Script step says "Not made
  yet: choose the languages and press Apply", and the Publish step that it's not made (publishing doesn't wait).
- Try again (`prepareAgain`) stays for after the local AI was down.

## Consequences

- A lesson can be published without its translations if Apply is never pressed; the Publish step says so.
- Script edits after the work has finished need another Apply to be translated.
