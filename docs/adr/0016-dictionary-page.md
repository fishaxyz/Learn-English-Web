# ADR 0016: The Dictionary page, and the word card's sentence buttons

- Status: accepted
- Date: 2026-11-29

## Context

- **A Dictionary next to Reading.** The owner wants one in the site's top bar. The Quick dictionary (ADR 0014) only
  holds the words of published lessons. The reference data (Wiktionary, ~430,000 entries) is already in the
  database.
- **The tap clash.** In "On demand" translation mode, tapping a sentence used to show its translation and play it.
  Since the Quick dictionary, almost every tap lands on a word and opens its card instead.

## Decision

- **Dictionary page** (`/dictionary`, "Dictionary" in the top bar):
  - It searches the whole reference dictionary by the start of a word (`dictionarySearch`, rate-limited per
    visitor, indexed for "starts with"), or browses by letter A–Z.
  - The exact word comes first, then its base forms ("disrupted" → disrupt), then the other matches.
  - Each word shows its part of speech, UK/US IPA, a short meaning and the translation in the learner's language
    (the reading pages' setting, also chosen on the page).
  - Words in the site's Quick dictionary use the site's version (editors' corrections), with 🔊 UK/US and links to
    up to 3 lessons.
  - "Only words from our lessons" lists just those.
  - Other words have no sound: voicing what anyone searches would spend credits on demand.
- **Word card buttons.** The card gets **🌐 Translate sentence** (the sentence's translation shows in the card, in any
  display mode) and **▶ Play sentence** (with a voice-over). Each button shows only when the lesson has what it
  needs. A tap on a word opens its card, and the sentence stays one more tap away.

## Consequences

- Wiktionary lists some forms as words of their own ("disrupted", an adjective). They come first when typed
  exactly, with the base word right after.
- "In our lessons" also lists test lessons published in the development database.
