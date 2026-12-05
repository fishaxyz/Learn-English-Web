# ADR 0033: Translation and grammar one step at a time, from the Publish step

- Status: accepted (changes ADR 0032: when the work starts and in what order); where it starts, its order and its
  languages changed in ADR 0034 (the Script step); the pauses stay
- Date: 2026-12-05

## Context

ADR 0032 made a reading's Vietnamese translation, Analysis Mode and chunk-by-chunk translation automatic, starting
on every script save, with the translation and the analysis running at the same time. On the owner's computer the
local language model and spaCy together kept the machine busy, and every save of the script started the work again
while the editor was still writing. The owner wants the work light on the device: one step at a time, with a rest in
between, and only once the lesson is ready to publish.

## Decision

- **Starts when the Publish step opens** (`startPreparation`), not on save, not on Auto Create Lesson. It starts once
  per saved script: if this script's translation or analysis was already made or tried, opening the step again does
  nothing, and **Try again** (`prepareAgain`) is for whatever is still missing.
- **One step at a time, in order:** Vietnamese translation → Analysis Mode → chunk-by-chunk translation (with its
  chunk links) → the voice-over. A step whose sentences are all done is skipped. The chain only moves forward: a
  step that finished with nothing (the local AI was down) never repeats on its own.
- **A pause after each step:** the next job is queued with `available_at = now() + PREPARATION_COOLDOWN_SECONDS`
  (180 by default; 0 in the end-to-end tests), timed by the database clock as claiming is. The Publish step shows the
  step under way, or "Starts in 2:41" during a pause.
- **The voice-over comes last:** for readings, its button stays disabled while the work runs and for one more pause
  after the last step (`voiceOverAt`). It's still started by hand: it spends ElevenLabs credits.
- **Publishing waits** while any step is running or waiting out its pause (unchanged from ADR 0032), not for the
  last pause before the voice-over.
- When the automatic work is off (API tests, the seed), saves queue translation and analysis as before ADR 0032.
  Non-readings and other languages are unchanged: a finished translation gets its chunk links straight away.

## Consequences

- A reading takes longer at the Publish step: three pauses of 3 minutes, plus the work itself, before the
  voice-over opens. Editors can leave the step or close the page meanwhile: the work continues in the job queue.
- The script steps no longer cost any local-AI time: only opening Publish does.
- The voice-over lock is in the dashboard only; the API doesn't refuse an early voice-over.
