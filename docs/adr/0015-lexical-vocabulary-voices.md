# ADR 0015: Lexical Vocabulary items said aloud

- Status: accepted
- Date: 2026-11-29

## Context

Learners want to hear each Lexical Vocabulary item. The owner chose:
- the item only, not its examples;
- UK and US voices;
- a sentence structure ("Only recently have + S + V3") says its example from the text.

## Decision

- **What's said.**
  - An item says its own words.
  - A structure says its example from the text (or its first example, or its words before the pattern).
- **Spoken phrases are shared by the site.** Publishing a lesson adds its approved items as `dictionary_phrases`,
  keyed by the text said. A phrase another lesson already has is reused, never voiced again.
- **Single words use the Quick dictionary.** A single-word item ("disrupt") uses its Quick dictionary entry (ADR
  0014), which the lesson's words job adds and voices.
- **Voicing.** Phrases are voiced in the same `dictionary.voice` batches as dictionary words, after them. They use
  the same voices, the same credit warning and stop, and keep the test stack apart in the same way.
  Published Lexical Vocabulary items are frozen, so the sound lives on the phrase, not on the item.
- **Links and cards.** `PublicLexicalItem.audioUk` / `audioUs` link to the files (`/media/words/<asset>`). The
  Lexical Vocabulary card shows 🔊 UK and 🔊 US beside the item, outside its open/close button.
- **Older lessons.** "Add words from published lessons" (admin page) adds their items' phrases too.

## Consequences

- A 30-item lesson uses roughly 1,000 characters (UK + US); words already in the dictionary cost nothing.
- An item with no single word in the Quick dictionary (not in Wiktionary, or not in the text) has no sound.
