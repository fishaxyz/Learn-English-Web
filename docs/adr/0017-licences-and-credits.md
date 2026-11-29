# ADR 0017: Licences and credits for outside sources

- Status: accepted
- Date: 2026-11-29

## Context

The site plans to go commercial. It shows dictionary content from Wiktionary (CC BY-SA 4.0). That licence allows
commercial use, given attribution (the source, the licence, and that changes were made), and ShareAlike (adapted
entries stay under CC BY-SA). Other outside parts come with their own terms.

## Decision

- **Every card credits Wiktionary as the licence asks.** Quick dictionary cards, and the Dictionary page as a whole,
  say "Adapted from the Wiktionary entry 'word' by its contributors (shortened, and sometimes corrected by our
  editors) · CC BY-SA 4.0 · Credits":
  - the word links to its Wiktionary entry, where its authors and history are;
  - the licence links to its text;
  - "Credits" links to the Credits page.

  Each result on the Dictionary page links its own entry.
- **Credits & licences page** (`/credits`, linked in every page's footer):
  - Wiktionary, via Wiktextract (kaikki.org), with what we changed and the reader's rights: our adapted entries are
    CC BY-SA 4.0 too;
  - the Wikimedia trademark notice (no endorsement);
  - ipa-dict with its MIT notice in full, as its licence requires;
  - machine translations and voices;
  - fonts (the site's Nunito, Patrick Hand and Literata, and the PDFs' Noto Serif and DejaVu Sans).
- **The admin page** reminds editors that corrected entries stay under CC BY-SA.
- **Kept apart.** The site never offers the dictionary data as a download or an API. If it ever does, that data must
  be CC BY-SA 4.0 too. Lessons, vocabulary sheets, questions, recordings, design and code aren't affected by
  ShareAlike.

## Before going commercial (to check, not code)

- **ElevenLabs:** the plan's terms must allow commercial use of the generated audio (free plans haven't).
- **The local AI's model licence** (Qwen3 is published under Apache 2.0) for the machine translations: confirm it for
  the exact model file.
- **A lawyer's review** of these credits and of the site's own terms.
