# ADR 0020: Word links between sentences and their translations

- Status: superseded by ADR 0021 (word links removed on 2026-11-30: about 60% accurate; chunk translations replace them)
- Date: 2026-11-29

## Context

The owner hid the Quick dictionary card on the article (ADR 0014 stays: its data feeds the Dictionary page and the
Lexical Vocabulary sounds). In its place, learners reading with a translation should see which words match: hovering
"rely on" lights up "phụ thuộc vào" in the translation below, and the other way round. Translations are whole
sentences (ADR 0009), so the matching pieces have to be worked out. The owner chose the local language model
(Qwen3, already used for translations) over a dedicated alignment model.

## Decision

- **Links are stored with each translation**: `sentence_translations.links`, a list of pairs of code-point spans,
  one into the English sentence (from its start, so they survive the sentence moving) and one into the translation.
- **A job of its own** (`translations.align`): after a translate job saves new translations, their links are
  drafted next; an editor can also press "🔗 Link words" (those without links) or "Link words again" (all of them).
  The worker sends a few sentence pairs at a time; the model lists matching pieces, copied from each sentence.
  A piece is kept only if it is really in both sentences, as whole words, not overlapping another piece.
- **Only drafts change**, and only translations that still read as they did when asked. If the lesson was
  published meanwhile, or the editor changed the translation, those links are dropped.
- **Editing keeps what still fits**: when an editor approves a changed translation, each link's translated words
  are looked for again in the new text; links whose words are gone are dropped.
- **The dashboard** shows each translation's links ("rely on → phụ thuộc vào") so editors can check them.
- **On the reading page**, a link lights up only where its translation is showing (Sentence by sentence, or a
  tapped sentence in On demand): hovering, or tapping on a phone, a linked piece of the English or of the
  translation highlights both, in butter yellow (the browser's highlight API, so nothing re-renders).
- **The Quick dictionary card is off on the article** (a `quickDictionary` setting on the reading page, off; its
  Reading settings switch is gone), so it can come back without rebuilding it.
- Browser tests use the test stack's stand-in (`TRANSLATION_PROVIDER=fake`): each English word linked to itself in
  the "[VI] …" translation.

## Consequences

- Qwen3 links chunks more than single words (typically two to five words: "remain far greater threats" ↔ "vẫn là
  những mối đe dọa lớn hơn"), even when asked for shorter pieces. They are mostly accurate; an editor checks them.
- A published lesson gets links through a new draft: start one, press "Link words", then publish.
- Without the local model running, no links are made (the job finishes with none, like translating).
