# ADR 0021: Chunk-by-chunk translations

- Status: accepted
- Date: 2026-11-30
- Replaces: ADR 0020 (word links)

## Context

Word links (ADR 0020) asked the local language model to find matching pieces in a sentence and its free translation.
The owner found them about 60% accurate: the model had to decide both where each English piece starts and ends and
where its meaning sits in a translation that orders things differently. Analysis Mode (ADR 0019) already splits
each sentence into editor-approved chunks (its Subject, Verb, Object, Complement and Adverbial parts). The owner
chose to translate those chunks one by one and show each translation beneath its chunk, Vietnamese first, with room
for other languages.

## Decision

- **The chunks come from Analysis Mode**: only sentences whose analysis is approved get chunk translations, one
  translation per part, in order. Small joining words between parts ("and", "that") stay untranslated.
- **One row per sentence and language** in `chunk_translations`: the sentence, its chunks (code points from the
  sentence's start, their part, and their translation), DRAFT or APPROVED. A row belongs to the chunks it was made
  from: if the sentence or its approved chunks change, it no longer fits, isn't shown, and is drafted again on request.
  Saving the script keeps rows whose sentence is still there; a new draft starts with the published ones.
- **Drafted by the local language model** (`translations.chunks`): a few sentences per request, each whole sentence
  shown with its sentence translation (when there is one, so the words agree) and its numbered chunks; one answer
  per chunk. A sentence with any chunk unanswered is left for another try. Only drafts change.
- **Editors** find it in the Translation section, under the sentence translations ("Chunk by chunk · Vietnamese"):
  "Translate chunks", one field per chunk to edit, and approve per sentence or all at once.
- **Languages**: `CHUNK_LOCALES = ["vi"]` on the API and the dashboard; the table, job and GraphQL already take a
  locale, so French and German are a matter of adding them to the list (and checking quality).
- **On the reading page**, a third display mode, **Chunk by chunk**: a paragraph with chunk translations is laid out
  again as little columns, each English chunk over its translation in its Analysis Mode colour; hovering (or tapping)
  a chunk colours both. The English is the lesson text character for character, so read-along, sentence taps and
  Analysis Mode colours still line up; translations are `data-extra`. Sentences without chunk translations keep their
  sentence translation; a lesson without any says so and shows whole sentences.

## Consequences

- Chunk translations follow English word order: clear for learning, less natural than the sentence translation, which
  stays in the other display modes.
- A sentence needs an approved analysis first, so preparing a lesson takes Analysis Mode, then chunks.
- In Chunk by chunk, keywords in bold show as plain text inside chunked paragraphs (the paragraph is laid out again
  from its text); every other mode keeps them bold.
- First tries on The Vanishing Dark were accurate chunk by chunk; slips (an untranslated "He", a verb absorbing words
  the analysis left without a part) are for the editor to fix.

## Update (2026-12-05): the "Chunk by chunk" display mode is removed

The owner removed "Chunk by chunk" from the reading page's display modes and brought back "Paragraph by paragraph"
(removed on 2026-11-29): each paragraph's sentence translations together in one block under it. The modes are now On
demand, Sentence by sentence and Paragraph by paragraph; a saved "Chunk by chunk" falls back to Sentence by sentence.
Chunk translations themselves stay: they're made, reviewed in the CMS and shown in chunk cards (ADR 0023), and chunk
links (ADR 0022) work in the paragraph block too (each sentence's piece keeps its `data-translation` mark). The
article download follows the mode: `&layout=paragraph` puts each paragraph's translation under it (ADR 0013).
