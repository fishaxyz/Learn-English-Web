# ADR 0036: Paragraph letters kept beside the text, shown in a circle

- Status: accepted
- Date: 2026-12-05

## Context

Exam-style readings letter their paragraphs so questions can say "Which paragraph…": the owner's script files start
each paragraph with "[A] - ", older ones with "A" and spaces. The script-file reader dropped the older form and kept
"[A] - " in the text, where the voice-over read it aloud, the translations translated it and Analysis Mode parsed it.

## Decision

- A paragraph's letter is stored **beside its text**, as `attrs.label` (one capital letter) on the paragraph node,
  never in the text. Rich-text schema version 1 accepts it (null means none and is dropped).
- **One pattern** (`@english/graphql/paragraph-label`): "[A] - ", "[A]: ", "[A] ", "A - ", "A" followed by two or
  more spaces or a tab, at the very start of a paragraph and followed by its text.
- **Where letters become labels:** the script-file reader (labels kept per paragraph); the editor (typing or pasting
  "[A] - " at a paragraph's start turns it into the circle; Backspace at the start of a lettered paragraph removes
  it; Enter starts the next paragraph without one; an older draft's inline letters are shown as circles on load); and
  the API, for every document it validates (an inline letter is moved into `label`).
- **Shown** as a letter in a circle before the paragraph: in the editor (CSS on `p[data-label]`) and on the reading
  page (`.paragraph-label`, marked `data-extra` so read-along and vocabulary offsets skip it; screen readers hear
  "Paragraph A").
- **Not read:** the voice-over, the translations, Analysis Mode and the chunk translations work on the text, which no
  longer has the letter. For a draft saved before this change, the voice-over text also skips an inline letter (its
  read-along offset accounts for it), and the reading page hides an inline letter and shows the circle.

## Consequences

- Lessons published before keep their letters in the text until a new draft is saved; they still look right.
- Questions that name paragraphs ("Paragraph C") match the circles.
