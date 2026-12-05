# ADR 0037: Our own chunk aligner for chunk-by-chunk translations

- Status: **removed** (2026-12-05). Built and measured, then taken out: chunk-by-chunk translations are made only by
  Qwen3-4B-Instruct-2507 (ADR 0038, 0039). Kept as a record of what was tried and measured.
- Date: 2026-12-05

## Context

A reading's chunk-by-chunk translation (ADR 0021) and its chunk links (ADR 0022) were two jobs for the local
language model (Qwen3-14B): minutes per lesson and about 10 GB of memory. Both answer the same question: given an
English sentence, its Analysis Mode chunks and its translation, which piece of the translation means each chunk.
That is word alignment. We measured it on 52 real sentences from four lessons against a hand-made answer key
(396 chunks, a 40-sentence set and 12 held-out sentences):

| | F1 (40) | F1 (12) | exact (12) | per sentence | memory |
|---|---|---|---|---|---|
| Qwen3-14B chunk links | 0.809 | 0.824 | 63% | seconds | ~10 GB |
| awesome-align, fine-tuned mBERT ("with co") | **0.908** | **0.885** | 48% | ~60 ms | ~2–3 GB |
| SimAlign, mBERT, itermax | 0.886 | 0.851 | 49% | ~80 ms | ~1 GB |

Vietnamese word segmentation raised the aligner further (underthesea: F1 0.923 held-out, 67% exact; Stanza: 0.895),
but the owner wants no language-specific tool: the stack must serve French and German too, which need none.

## Decision

- **Our own module** (`content_engine/alignment`): awesome-align's method (Dou & Neubig 2021, BSD-3-Clause), rewritten
  on current transformers: a multilingual BERT fine-tuned for alignment (`aneuraz/awesome-align-with-co`, BSD-3-Clause,
  pinned revision); an English and a translated word align when each is the other's likely match at layer 8 (softmax
  both ways above 0.001). Words are split at spaces and punctuation: any language, Vietnamese syllable by syllable.
  Checked: it reproduces the original tool's alignments exactly on all 162 sentences (3,684 pairs).
- **A piece per chunk**: one continuous stretch of the translation from the first to the last aligned word. It is both
  the chunk's translation and its chunk link. A chunk nothing matched gets an empty piece.
- **"Worth a look"** (`unsure` on the chunk): nothing matched, the piece overlaps another chunk's, or fewer than half its
  words matched. About 1 chunk in 9 is flagged, about half of them really wrong. A piece missing an edge syllable
  ("bào đặc" for "tế bào đặc biệt") is the commonest small error and isn't flagged: no simple rule singles it out
  (tested: flagging unmatched neighbours flags over half of all chunks; extending pieces over them didn't help).
- **One job**, `translations.align`, per language, after the translation and Analysis Mode (the Apply chain, ADR
  0035). Not an AI job: it never waits for the AI's rests. Results are approved as they come (ADR 0032), stored where
  the chunk translations and links always were, so the reading page and the review panels are unchanged.
- **Qwen stays**: `CHUNK_TRANSLATION=qwen` brings back the language model's chunks and chunk links. The owner decides
  after reviewing the aligner.
- The worker gets CPU-only PyTorch (2.11, the last with macOS 13 wheels) and transformers; the model (~0.7 GB) is
  downloaded on first use into the `aligner-models` volume. The browser tests use a stand-in that aligns identical
  words (their translations repeat the English).

## Consequences

- Each language's chunks take seconds, not minutes, and don't need the local AI or its pauses.
- About half the pieces are exactly right; most of the rest miss a small word or a syllable at an edge. Phase 3
  (planned): fine-tune the aligner on the lessons' own sentence pairs (awesome-align's self-supervised objectives need
  no hand-made alignments), offline, and ship it only if it beats this one on the answer keys.
- Chunk translations are now exact pieces of the sentence translation (no separate wording per chunk), and inherit
  its mistakes.
- The fine-tuned model is a third-party copy of the authors' weights; before going commercial, take it from the
  authors' own release.
