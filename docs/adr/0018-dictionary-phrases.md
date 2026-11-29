# ADR 0018: Phrases in the Quick dictionary

- Status: accepted
- Date: 2026-11-29

## Context

The Quick dictionary (ADR 0014) gave each word its own card, so "relied on" opened "rely" and "on" separately, and
"took it away" gave "take" and "away". Learners need the phrase's meaning: phrasal verbs ("take away", "give up"),
verbs with their preposition ("rely on"), and fixed expressions ("in terms of", "as well as"). The reference data had
single words only.

## Decision

- **The reference data keeps phrases.** The Wiktionary import also keeps entries of two to four words that are verbs,
  phrases (Wiktionary's "phrase" and "prepositional phrase"), prepositions, conjunctions, adverbs or adjectives. It
  leaves out noun phrases ("climate change"), so hovering "change" still opens its own card. It also leaves out
  phrases that match ordinary text more often than they mean themselves: those ending in an article or a pronoun
  ("on the", "make it" in "make it easier", "in one"), those starting with "of", "and", "or" or "but" ("of the
  world"), and Wiktionary's "just its words" meanings ("may be: used other than figuratively or idiomatically"). When Wiktionary has no
  IPA for a phrase, it is put together from ipa-dict's IPA for its words ("carry out" → /ˈkæ.ɹi aʊt/).
- **A phrase's main meaning is its most translated one.** Wiktionary often lists the literal meaning first ("carry
  out: to hold while moving it out"). The meaning with the most translations is the one people look up ("to
  fulfill"; "switch off" → the device, not "to lose interest"). Without translations, the first meaning tagged
  idiomatic. Single words keep Wiktionary's order.
- **The worker suggests, the dictionary decides.** For each lesson, the worker (spaCy) lists candidate phrases:
  - a verb with its particle or preposition, from the sentence's grammar, up to three words apart ("took it away" →
    take away, "turned the lights off" → turn off), with the verb's form ("past tense of");
  - runs of two to four words within a sentence, as written, and with a first verb in its base form ("paying
    attention" → pay attention).

  The API keeps only the candidates the reference data has. Where they overlap, the one with the most words wins
  ("look forward to" over "look … to"). A phrase's words then get no cards of their own. A phrase the dictionary
  doesn't have leaves its words as they were.
- **One card for every part.** A phrase is saved as its parts (a split phrase has several), which share
  `phraseStart`. Hovering or tapping any part underlines them all and opens one card: "took … away (phrasal v) / past
  tense of take away". Multi-word verbs are labelled "phrasal v", other phrases "phrase".
- **Voiced and translated like words.** A phrase is an entry like any word: voiced once in its base form, UK and US,
  and reused by every lesson; Vietnamese gaps are drafted by the local AI.
- **Lessons done before phrases are scanned again on request.** The words job's key carries a version
  (`dictionary-words:2:`), so lessons scanned before this decision count as "not in the dictionary yet" in the admin
  page until "Add words from published lessons" is pressed. Only new entries are voiced.
- **Dictionary search** finds phrases by prefix, and an inflected first word finds its phrase ("relied on" → rely on).

- **The worker may send bigger results.** A lesson's phrase candidates are a few hundred KB, so requests that carry
  the worker's service token may be up to 2 MB; everyone else keeps the 100 KB limit.

## Consequences

- Wiktionary doesn't have every phrase learners think of as one: it has no "rely on" entry, so "rely" and "on" stay
  separate cards.

- Some grammar matches are wrong in context: "walk on the beach" can open "walk on" when Wiktionary has it. Editors
  can't yet split a phrase back into words; that can be added if it happens often.
- Wiktionary's phrases are many: expressions made only of small words ("such as", "in order to") get cards too.
