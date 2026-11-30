# ADR 0022: Chunk links in sentence translations

- Status: accepted
- Date: 2026-11-30

## Context

The owner wants, in the Sentence by sentence and On demand displays, that pointing at an English chunk lights up the
piece of the sentence translation that means it ("For most of the Earth's history" → "Trong phần lớn lịch sử Trái
Đất"), in every translation language. Free word links (ADR 0020) were about 60% accurate because the model had to
choose the English pieces too. Here the English pieces are fixed: the sentence's approved Analysis Mode chunks
(ADR 0019). Chunk-by-chunk translations (ADR 0021) stay as their own display mode.

## Decision

- **Links live with each translation**: `sentence_translations.chunk_links`, one per chunk that has a piece:
  the chunk's span (code points from the sentence's start) and the piece's span in the translation.
- **A job of its own** (`translations.chunklinks`), drafted by the local language model: a few sentences per request,
  each with its translation and its numbered chunks; for each chunk the model copies the words of the translation
  that mean it. A piece is kept only if it is really in the translation (whole words, any case, edge punctuation
  trimmed), not overlapping another chunk's piece. Chunks with no continuous piece ("is", "that" in Vietnamese)
  simply have no link.
- **When**: right after a translate job saves translations, and when an editor presses "🔗 Link chunks" (the
  translations of analysed sentences that have no links for their current chunks) or "Link chunks again" (all).
  Only drafts change, and only translations and chunks that are still the ones the job was given.
- **They follow edits**: an approved, edited translation keeps the links whose words are still in it. If a sentence's
  chunks change in Analysis Mode, links for chunks that no longer exist aren't shown; the dashboard counts the
  translations to link again.
- **Dashboard**: under each translation, its links ("For most of the Earth's history → Trong phần lớn lịch sử Trái
  Đất") for the editor to check.
- **Reading page**: where a sentence's translation shows (Sentence by sentence, or a tapped sentence in On demand),
  hovering a linked chunk, or its piece of the translation, lights up both in the chunk's Analysis Mode colour
  (Subject blue, Verb red, Object green, Complement purple, Adverbial amber; the API sends each link's part), drawn
  above the sentence-under-the-pointer tint so both sides match exactly; a tap does the same on a phone.

## Consequences

- A first try on eight sentences of The Vanishing Dark linked 56 of 59 chunks, all correctly; the three without a
  link had no word of their own in the Vietnamese.
- Sentences need an approved analysis to have links: preparing a lesson goes Analysis Mode, translation, links.
- Links work for Vietnamese, French and German alike; their quality was checked in Vietnamese.
