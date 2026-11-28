# ADR 0014: Quick dictionary

- Status: accepted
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


## Decision (stage 2: the site's dictionary)

- **Built at publishing.** Publishing queues `dictionary.words`. The worker (spaCy) lists the lesson's words, each
  with its place, base form, part of speech in the sentence, and form ("past tense of"…).
  - Small words (stop words) and names are left out.
  - The API matches each word to the reference data by base form and part of speech, or by the word as written when
    spaCy's base form isn't a word ("specie").
  - New base words become `dictionary_entries` for the site, and the lesson's word map is saved in
    `revision_words`.
  - The lesson page is refreshed once the words are saved.
- **Reuse.** A word already in the dictionary is reused, so it is never voiced again.
- **Vietnamese.** Missing Vietnamese is drafted by the local AI (`dictionary.translate`), in batches, and shown as a
  machine translation. Each publish gives the AI another try at words it couldn't translate.
- **Voices.** Each new entry is voiced once in the site's UK and US voices (`dictionary.voice`, `eleven_multilingual_v2`).
  A site's first voices are the first UK and US ones in the catalog, and editors can change them.
- **Credit stop.** Before voicing, the worker reads the month's characters and counts them as it goes.
  - From 80% of the month's characters, a warning shows on every dashboard page.
  - At 95%, voicing stops: words wait without sound until an editor resumes, or a day has passed and the check runs
    again.
- **Audio links.** Word audio has a lasting link (`/media/words/<asset>.<ext>`) while an entry uses it.
- **The test stack is kept apart.** The test stack (fake voices, fake AI) shares the development database, so:
  - entries record which provider made their audio, and the real provider voices again what the test stack voiced
    (silence), never the other way;
  - stand-in translations are saved as "fake", and the real AI replaces them, never the other way;
  - voices the real provider doesn't know are replaced, and the test stack never replaces chosen ones.

## Decision (stage 3: the learner's card)

- A **"Quick dictionary"** switch in Reading settings, on by default.
- When it's on:
  - a tap on a word, or the mouse resting on it for a moment, opens its card;
  - a tap anywhere else in a sentence still plays the sentence.
- The card shows:
  - the word as written and its part of speech, e.g. "disrupted (v)";
  - its form and base form, e.g. "past participle of **disrupt**";
  - UK and US IPA with 🔊;
  - the short English meaning;
  - the translation in the learner's language (marked "machine translation" when the AI drafted it);
  - the Wiktionary credit.
- It is a small box beside the word on a computer, and a sheet at the bottom on a phone.

## Decision (stage 4: the admin page)

"Quick dictionary" in the dashboard:
- word counts and what's waiting;
- the credit meter and Resume;
- the UK and US voices, with "Voice all words again" (asks first);
- "Add words from published lessons" for lessons published before the dictionary (uses credits for their new
  words);
- searching words, correcting their IPA, meaning or Vietnamese (an editor's Vietnamese is kept as theirs), and
  voicing a word again.

## Consequences

- **One meaning per word for the whole site:** Wiktionary's first usable meaning. It isn't always the one a lesson
  uses ("adopt" → "take a child into a family"). Editors can correct it, which changes it for every lesson; a
  meaning chosen per sentence by the local AI could come later.
- **Wiktionary's Vietnamese can be odd** ("disrupt" → "làm phiền, ngán đường"). Editors correct it in the admin page.
- **Lessons published from tests are real lessons in the development database.** Their words go into the dictionary
  too, and the real stack voices them (once).
