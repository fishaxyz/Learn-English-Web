# ADR 0023: Chunk cards when the translation is off

- Status: accepted
- Date: 2026-12-02

## Context

With the translation off, learners still want a quick meaning while they read. Single-word cards (ADR 0014) give a
word's dictionary meaning, not what it means in this sentence. The owner asked that pointing at a word open a card for
its Analysis Mode chunk (ADR 0019), translated as a whole ("For most of the Earth's history" → "Trong phần lớn lịch
sử Trái Đất").

## Decision

- **When**: the Translation switch is off, the Quick dictionary is off, and the lesson has chunk links (ADR 0022) or
  chunk translations (ADR 0021) in the learner's language. With the translation on, nothing changes.
- **The meaning**: the chunk's linked piece of the approved sentence translation (any language); otherwise its
  chunk-by-chunk translation (Vietnamese for now). A chunk with neither gets no card. Nothing new is stored or drafted.
- **The card** (`apps/website/components/chunk-card.tsx`): the chunk's part (e.g. "S · Subject") and the chunk in that
  part's colour, its meaning in the learner's language, and ▶ Play sentence when the voice-over has word timings. The
  chunk lights up in the text in the same colour (the `translation-link-<part>` highlights).
- **Computer**: the chunk lights up as soon as the mouse is over it; the card opens when the mouse rests (350 ms) and
  closes when it leaves both the chunk and the card. A click still plays the sentence.
- **Phone**: a tap on a chunk opens the card as a sheet at the bottom (instead of playing the sentence); its × or a tap
  elsewhere closes it.

## Consequences

- Cards appear only on sentences with an approved analysis and links or chunk translations, so preparing a lesson
  (Analysis Mode, translation, links) also gives it cards.
- On a phone a tap no longer plays a sentence that has chunk cards; the card's ▶ Play sentence does.
