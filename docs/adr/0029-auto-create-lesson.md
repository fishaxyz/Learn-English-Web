# ADR 0029: Auto Create Lesson

- Status: accepted
- Date: 2026-12-04

## Context

Writing a reading lesson by hand takes an editor a long time: the passage, then its questions, vocabulary and
translations. The owner wanted the CMS to write a whole lesson automatically, like an editor would, while keeping
the manual "New lesson" page as it is. A hosted model would write better but costs money per lesson; the owner chose
the local model (Qwen3-14B, ADR 0007), which is free but slower and weaker.

## Decision

- **A separate entry point.** "✨ Auto Create Lesson" in the Reading Library, for owners and admins only
  (`lessons.auto`). The manual "Create reading" page is unchanged.
- **The form.** An optional topic (the model picks one if empty), a level (A2–C1), a length (about 400, 600 or 800
  words: 4, 5 or 7 paragraphs) and "Academic exam-style" (formal register, one clear idea per paragraph for
  matching questions, testable details; never an exam name or a copied passage).
- **The draft is made at once,** titled "✨ AI is writing: <topic>" with a temporary `ai-…` web address, and opens in
  the normal editor while a `lessons.write` job writes it in the background.
- **Small, checked steps** (a 14B model on a CPU does better that way): an outline first (title, one-sentence summary,
  one main point per paragraph, told the site's other titles to avoid), then each paragraph with the plan and the
  paragraph before it. Each paragraph is checked for length (60–160% of its share) and exam names, and asked again
  (up to three tries). The API checks again: empty or exam-naming paragraphs are left out.
- **Then the lesson's usual helpers** start on the script, exactly as an editor's buttons would: question suggestions
  (ADR 0008), vocabulary suggestions (ADR 0007), Vietnamese translations (ADR 0009) and Analysis Mode (ADR 0019).
  **Everything arrives as drafts to check**; the AI never publishes. The web address follows the written title.
- **Not automatic:** the voice-over (it uses ElevenLabs credits), French and German translations, chunk translations.
- **Safe with editors:** if someone types a script before the AI finishes, theirs is kept and the AI's is dropped.
  After a failure (the model down), the editor shows "Try again" while the script is empty.
- **Cool-down rests** apply (ADR 0028): `lessons.write` counts as AI work.

## Consequences

- A lesson takes roughly 15–30 minutes of the Mac's CPU, more with rests; several can be queued and left to run.
- The model can state things that aren't true: the editor's check of facts and wording is part of the process, and
  the editor shows "✨ Written by the local AI. Check the facts…" on such lessons.
- The writing step can later be pointed at another model (a hosted one, or a bigger local one) without changing the
  rest: the API only sees a title, a summary and paragraphs.
