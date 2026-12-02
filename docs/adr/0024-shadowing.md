# ADR 0024: Shadowing switch

- Status: accepted, switch hidden for now (`SHADOWING_SHOWN` in `apps/website/components/reading-experience.tsx`)
- Date: 2026-12-02

## Context

Shadowing is a listening and speaking drill: the learner hears a sentence and says it straight after, copying its
rhythm and sounds. Translations and meaning cards distract from it, and a tap on the text should play a sentence
rather than open a card.

## Decision

- A **Shadowing** switch beside Translation and Analysis Mode on the reading page, remembered with the other reading
  settings (`shadowing` in `learn-english-web:reading-prefs`). Off by default.
- While it is on: no sentence or chunk translations in any display mode, no chunk links, no chunk cards (ADR 0023) and
  no Quick dictionary cards (ADR 0014). The Translation switch shows off. Hovering a sentence tints it, and a tap or
  click on any sentence plays it (when the voice-over has word timings). Analysis Mode is unchanged.
- The learner's Translation choice is kept, not overwritten: turning Shadowing off brings their translation back.
  Turning Translation on, or picking a display mode in Reading settings, turns Shadowing off.
- The hint above the article says "Shadowing: tap a sentence to hear it, then say it aloud.", or that the voice can't
  play single sentences.
