# ADR 0019: Analysis Mode

- Status: accepted
- Date: 2026-11-29

## Context

The site is for IELTS learners, who need to see how English sentences are built, especially long ones. The owner
asked for "Analysis Mode": each part of a sentence labelled by colour. They chose the five sentence elements
(SVOCA) **plus clauses**, shown on the Article itself under an on/off switch, not in a separate tab.

A test of the grammar tool already in the project (spaCy's small English model) showed it gets Subjects and Verbs
nearly always right, and Objects, Complements and Adverbials wrong in about 3 of 4 harder sentences. A wrong colour
teaches wrong grammar, so a person must check every sentence.

## Decision

- **Five parts, one colour each, always with its letter**: Subject (blue), Verb (red), Object (green), Complement
  (purple), Adverbial (amber). The letter sits before the part's first word, so colour is never the only sign.
  Colours are theme tokens (`--color-role-*`), light and dark.
- **Clauses in brackets with a label**: relative clause, adverbial clause (· A), noun clause (· S, O or C, the
  part it plays). A clause's own words get their own parts, so a complex sentence shows both levels.
- **Drafted by the grammar tool, approved by an editor**, like translations (ADR 0009). One row per sentence in
  `sentence_analyses`: block id and code-point offsets, the English `source_text`, its parts and clauses (jsonb),
  `unsure`, and DRAFT or APPROVED.
  - "Draft the analysis" starts an `analysis.draft` job. The worker parses each sentence with spaCy (free, local,
    no AI credits) and returns parts and clauses as offsets.
  - The worker marks a sentence **unsure** when its parse looks doubtful: an Object followed by its own
    Complement, words left without a part, unusual relations. Editors can show only those.
  - The API keeps a draft only for a sentence that still reads as it did, with parts inside it that don't overlap.
  - Editors correct a sentence by clicking its first and last word and choosing a part, a bracket or "No part",
    then approve. Learners see approved sentences of the published revision only.
- **It follows the script**: on save, unchanged sentences keep their analysis (moved with them); changed ones are
  drafted again. A new draft starts with the published revision's analysis. It's optional for publishing.
- **On the reading page**: an "Analysis Mode" switch beside the tabs (above the article on a phone, where the tabs
  need the room), shown only for lessons with an approved analysis, off by default, remembered in the browser.
  - Turning it on colours the article (the browser's highlight API, so read-along and the Quick dictionary keep
    working) and shows a legend that can be folded away.
  - Letters and brackets are placed in the text as `data-extra`, so code-point offsets still line up, and hidden
    from screen readers.
  - A word's Quick dictionary card says which part it's in, and its clause.

- **A download, coloured like the page**: the lesson's Download menu offers "Analysis Mode" as PDF and Word once it
  has an approved analysis. It has a legend, then the passage with each part shaded in its colour, its letter
  before it, and clauses in brackets with their labels. The Word file uses shading and superscript. The PDF lays out
  these paragraphs word by word (measuring each piece and wrapping lines itself, keeping a letter with its word), as
  the PDF library can't shade flowing text.

## Consequences

- Editors spend a few minutes per lesson checking, mostly Objects, Complements and Adverbials.
- A larger spaCy model (`en_core_web_trf`) would draft better, but it needs PyTorch and a much bigger worker image.
  It can replace the small one without changing anything else.
- Sentences are split by the same rule as translations, so a sentence's analysis lines up with its translation and
  its sound.
