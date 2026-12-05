# ADR 0013: Lesson downloads (PDF and Word)

- Status: accepted
- Date: 2026-11-28

## Context

Learners want each lesson on paper or offline: the passage with its questions like a real IELTS Reading test, the
answers, and the vocabulary. The owner chose:
- the downloads are for the learner page only;
- the answer key is its own file, so learners can try the test first;
- the vocabulary comes in the learner's chosen translation language.

## Decision

- **The API makes the files.** Only the API can read answer keys.
  - The address is `GET /downloads/<revision>/<reading-test|answer-key|vocabulary>.<pdf|docx>`, with `?language=`
    for the vocabulary.
  - Only the version a lesson currently publishes has downloads, like lasting audio links (ADR 0005). Drafts,
    older versions and archived lessons give 404.
  - Published versions never change, so each file is kept in memory once made (60 at most).
- **One layout, two formats** (`apps/api/src/modules/downloads/document.ts`). Each file is described once as blocks
  (title, heading, labelled paragraph, box, page break), then drawn by `docx.ts` (the `docx` library) and `pdf.ts`
  (`pdfkit`).
- **The Reading test** is laid out like an IELTS paper:
  - paragraphs lettered A, B, C…;
  - "You should spend about 20 minutes on Questions 1–N";
  - questions numbered as IELTS numbers them: one per matching item, gap or letter to choose;
  - the TRUE/FALSE/NOT GIVEN (or YES/NO) legend;
  - gaps written as "(10) …………";
  - option lists only when the options are more than letters;
  - no answers.
- **The answer key** has every number's answer, with other accepted answers ("downwards / downward"), then the
  editor's explanation as written. It is public, as the owner chose: this is practice, not an exam (AGENTS.md §5.4).
- **The vocabulary** is the editor's sheet (ADR 0011), grouped by kind:
  - each item with its part of speech, pronunciation and the meaning in the chosen language;
  - then the definition, usage, examples with translations, synonyms with notes, and notes.
- **Fonts.** PDFs embed Noto Serif (Vietnamese, IPA) and use DejaVu Sans only for symbols Noto lacks (→ ↔ ⚠). ✅ and
  ❌ become ✓ and ✗. The fonts live in `apps/api/assets/fonts` with their licences, and the API image copies them.
  Word files name Times New Roman and let Word handle fallbacks.
- **Links.** `ReadingResource.downloads` lists the links on the API's public address (`MEDIA_PUBLIC_BASE_URL`). The
  reading page shows them in a Download menu.

## Consequences

- Files are made on the first request: 0.03–0.17 s each for "The Vanishing Dark" (measured locally); a repeat comes from the cache in about 2 ms.
- The answer key is open to anyone who downloads it, before or after trying the questions.
- When the API runs on more than one server, each keeps its own cache. A shared cache or stored files (R2) can come
  later.

## Update (2026-11-29): a Download tab

The menu in the lesson's top bar became a **Download** tab beside Article, Questions and Lexical Vocabulary. Each
file is a card with a preview and its PDF and Word buttons. A preview shows the file's PDF inside the card on a
computer, and opens it in a new tab on a phone (phones don't show PDFs inside a page). Previews ask for
`?inline=1`, which serves the same file to be shown rather than saved.

## Update (2026-12-05): the article as it's shown

The owner wanted the passage downloadable the way the learner is reading it.

- **"⬇ Download"** sits beside the article's Translation and Analysis Mode switches, on the line under the
  listening bar. Its menu says what the file will have, with PDF and Word buttons.
- **One more file, `article`** (`ARTICLE` in `ReadingResource.downloads`, always listed), takes the page's switches:
  - `?translation=vi|fr|de`: each sentence followed by its approved translation, in the learner's translation colour
    (`&color=` hex, default `1f4e8c`). Sentences come from the translations' own spans; text no translation covers
    stays in place, untranslated.
  - `&analysis=1`: Analysis Mode's colours, letters and clause brackets (as the Analysis Mode file), with its legend
    first.
  - Both: the coloured sentences, each with its translation under it. Neither: the title, summary and lettered
    paragraphs.
- **A document always shows translations sentence by sentence**, whichever display mode the page uses: "on demand"
  (tap to show) can't be on paper, and "chunk by chunk" isn't laid out in files (yet).
- The page sends the translation only when it's switched on and the lesson has some in the chosen language; Analysis
  Mode only when it's on and the lesson has approved analyses.
- Each combination is cached on its own; file names say what's in them (`…-article-vi-analysis.pdf`). Unknown
  languages or colours are refused (400). The Download tab doesn't show this file (it lives beside the switches).

## Update (2026-12-05): black text

Every document's text is black (#000000), as the owner chose: body text, titles, letters, notes, legends and page
numbers (before: #1a1a1a, with notes in grey #555555). Word files set black as the document's default colour, not
Word's "automatic" one. Only translations (the learner's translation colour) and Analysis Mode (its coloured letters
and highlights) keep colour.

## Update (2026-12-05): "[A] …" paragraph letters

A passage's paragraphs start with their letter in bold brackets, as the owner's script files write them:
"**[A]** For most of the Earth's history…", "**[B]** Insects are…". This replaces the letter hanging in a column to
the left, in the Reading test, the article download and the Analysis Mode passage (which is now lettered too). With
translations, the letter starts the paragraph's first sentence. A passage of one paragraph has no letter. Question
numbers and option letters keep their hanging layout.
