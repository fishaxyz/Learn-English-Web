# ADR 0014: Quick dictionary

- Status: accepted (built in stages; this records stage 1, the reference data)
- Date: 2026-11-28

## Context

Learners want a small card for any word in an article. The owner approved the design. The card shows:
- the word as tapped, with its part of speech;
- its base form ("past tense of disrupt");
- UK and US IPA with 🔊 buttons;
- a short English meaning;
- the translation in the learner's language, if one exists.

The Quick dictionary is different from Lexical Vocabulary, the editor's bold study items:
- it is one dictionary for the whole site;
- it grows lesson by lesson, so a word already in it is reused, never voiced again;
- its voices come from ElevenLabs, made once per word;
- a site-wide switch turns it on or off, on by default.

## Decision (stage 1: reference data)

- **Source.** Wiktionary's English extract from kaikki.org (CC BY-SA 4.0), with IPA gaps filled from ipa-dict (MIT).
  Each source is downloaded once by `pnpm docker:dictionary-import` and kept only as the rows cards need.
- **Table.** `dictionary_reference` has one row per word and part of speech: UK/US IPA, the most common usable
  meaning (shortened), and the vi/fr/de translations of that meaning. Translations live with each meaning in
  Wiktionary, so the card's own meaning comes first, then the next ones.
- **Left out:** inflected forms, names, phrases, and obsolete, archaic, dialect and slang meanings. A word's base form
  comes from the worker (spaCy) in its sentence.
- **Credit.** The card credits "Wiktionary (CC BY-SA)".

The first import read 1.5 million entries and kept 430,936 rows (147 MB, about 3 minutes). Coverage of "The
Vanishing Dark":

| What | Covered |
|---|---|
| Distinct words | 411 of 412 found |
| IPA | 410 |
| Vietnamese | 300 |
| French | 384 |
| German | 389 |

## Still to come

- Stage 2: dictionary entries per site, built when a lesson is published, with UK/US voices and the credit
  limit.
- Stage 3: the learner's card and the on/off switch.
- Stage 4: the admin page.
