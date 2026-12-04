# ADR 0031: Lesson vocabulary highlighted in the text, and suggested by the AI

- Status: accepted (changes ADR 0010's "the article is clean text")
- Date: 2026-12-04

## Context

Step 2 of a reading (ADR 0030) read the editor's vocabulary file into items, but nothing showed where those items
are in the passage: editors couldn't see them in the script, and learners only met them in the Lexical Vocabulary
tab. ADR 0010 had removed marked words from the article because the old AI links often didn't match their card. The
owner wants the file's items highlighted in the script and the article, and the AI to suggest more, with details.

## Decision

- **Step 2 is one of two ways, chosen first.** "Upload Vocabulary File" (the sheet, read as written) or "Suggest
  with AI". Choosing one hides the other; a lesson that already has items opens on the way they came (the file when
  any item is the sheet's). "↺ Start over" (after a confirm) removes every item of the draft and offers the choice
  again; it waits while the AI is working. Published lessons keep their items. The chosen card lists the lesson's
  vocabulary ("In the lesson" under the AI's drafts). The old "Words linked in the text" (AI links to the word bank)
  is no longer shown in the step; links already in a script still work.
- **Highlights are found, not stored.** One matcher (`@english/graphql/lexical-match`) finds each item in the text
  every time it's shown, so editing the script never leaves a highlight behind. An item is read as the sheet writes
  it: each word in its usual forms ("disrupt" finds "disrupted", "be vulnerable to" finds "are vulnerable to", common
  irregular verbs), placeholders as a few words in the same sentence ("separate A from B", "As + sb + puts it",
  "noun/adj", "…"), "one's" as any possessive, "a/b" as either word. Its fixed parts are highlighted. Each item is
  highlighted once, where it first appears; longer items win over shorter ones inside them, but paraphrases (long
  stretches of text) may cover other items. On the real Grief file all 39 items are found.
- **Where.** In the script editor (Step 1), as decorations (nothing is added to the document): approved items solid,
  items still to check dashed. On the learner's article, approved items only, in their kind's colour (as in the
  Vocabulary tab), through the browser's highlight API; a tap or click opens the item's card (meaning in the
  learner's language, definition, usage, examples, synonyms). They rest while Analysis Mode is on, which colours
  the same text.
- **AI suggestions** (`lexicon.suggest`). An editor asks; the local model reads the saved script and suggests up to
  12 keywords, collocations, idioms and phrasal verbs not in the lesson yet, each with a definition, a meaning in the
  chosen language, usage, its sentence and synonyms. The API keeps only items the matcher finds in the script (up to
  15 per run) and adds them as lexical items with `source = AI`, status DRAFT. An owner or admin approves them like
  the sheet's items (ADR 0030); they then join the lesson's vocabulary. A sheet that lists an AI item makes it the
  sheet's. Without the model nothing is suggested; the browser tests use a fixed fake.

## Consequences

- `lexical_items.source` (SHEET or AI); GraphQL `LexicalItem.source`, `Revision.lexicalSuggestions`,
  `suggestLexicalItems`.
- Matching is a heuristic: an unusual form (an irregular plural, a reworded idiom) may not be found. The item still
  appears in the Vocabulary tab; the editor sees which items are highlighted in the script.
- Auto Create Lesson (ADR 0029) still queues the old word-bank suggestions, which no screen shows now; whether to
  stop them is decided separately.
