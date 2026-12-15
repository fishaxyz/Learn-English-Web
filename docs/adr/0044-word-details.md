# ADR 0044: Word details on the Dictionary page

Date: 2026-12-15. Status: accepted.

## Context

The Dictionary page (ADR 0016) showed one short meaning, the pronunciations and a translation per word. The owner
wants each word as a section with its meanings, word family and synonyms, where choosing one shows it in an example
sentence (their reference: "COMPANIES", the sentence with "Businesses" marked, synonyms "corporations, businesses").

## Decision (the owner's choices)

- **Words from Wiktionary, examples from the local AI.** The Wiktionary import now also keeps, per word, up to 4
  meanings, the synonyms of the first three (not old, rare or rude ones; up to three words) and the word family
  (related and derived single words) as candidates (`dictionary_reference.senses / synonyms / family`, migration
  0042). For a Quick dictionary word the API sends the AI the meanings and the candidates that look common: words
  Wiktionary translates, and for the family, those holding the word's first four letters, with the family's family
  (decide → decisive → decisively, indecisive). The AI (the main model, Qwen3-14B) picks 1–3 meanings by number, up
  to 4 synonyms that fit the first meaning and up to 4 family words, and writes one example each, the word in
  [brackets]. A synonym's example is the first meaning's sentence with the synonym in its place. The worker keeps
  only given candidates and examples that mark the word once; the API checks again.
- **Shown at once, marked.** Learners see the details as soon as they're made, with a note that the examples are by
  our AI and the words are from Wiktionary. Editors can make a word's details again (Quick dictionary page).
- **Word family**, not grammar forms (decide → decision, decisive, decisively).
- **Only words from our lessons** (the Quick dictionary's everyday nouns, verbs, adjectives and adverbs) get details;
  other dictionary words keep the short card.
- Made in the background, 4 words a job, the next batch queued when one is done (and when new lesson words arrive).
  "Make word details" / "Carry on" / "Try the failed ones again" on the dashboard's Quick dictionary page, with a
  progress bar. Saved on `dictionary_entries.details` (with the model that answered), or `details_error`.
- **On the page:** the example sentence on top with the chosen word marked in yellow, then three groups of buttons:
  Meanings, Word family, Synonyms. Choosing one shows its sentence. With details, the short meaning isn't repeated.

## Consequences

- About 40 s a word on this Mac with Qwen3-14B, plus the worker's rests (ADR 0028): the ~1,300 lesson words take
  most of a day and night of background work. The 4B model is faster but writes worse examples.
- Wiktionary's synonyms are uneven: some words have none ("accept"), and the AI can only choose from what's there.
- Wiktionary's meanings are written for a general dictionary, not for learners, and can be long.
- `pnpm docker:dictionary-import` must be run once more to fill the new columns (done 2026-12-15).
