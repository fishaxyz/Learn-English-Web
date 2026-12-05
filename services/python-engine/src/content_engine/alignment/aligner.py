"""
Chunk alignment (ADR 0037): for each Analysis Mode chunk of an English sentence, the piece of the sentence's
translation that means it. It replaces the language model's chunk translations and chunk links with one light step:
the piece is both the chunk's translation and its link.

Words are aligned the way awesome-align does it (Dou & Neubig, 2021; BSD-3-Clause), rewritten here on current
libraries: each sentence goes through a multilingual BERT fine-tuned for alignment, and an English word and a
translated word are aligned when each is the other's likely match at layer 8 (softmax both ways, above 0.001). Words
are split at spaces and punctuation, so Vietnamese is aligned syllable by syllable, and French and German word by word.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Protocol

# awesome-align's multilingual BERT fine-tuned for alignment ("with co"), at a fixed revision.
MODEL = "aneuraz/awesome-align-with-co"
REVISION = "777756717e1fa9556e304d4d5db173ee386b9c16"
LAYER = 8
THRESHOLD = 1e-3
MAX_SUBWORDS = 500

# A word may have an apostrophe inside (don't, l'eau), straight or curly (U+2019).
WORD = re.compile(r"\d+(?:[.,]\d+)*|[^\W_]+(?:['\u2019][^\W_]+)*")


@dataclass(frozen=True)
class Word:
    text: str
    start: int
    end: int


def words(text: str) -> list[Word]:
    """A sentence's words, with their code-point offsets; punctuation is left out."""
    return [Word(m.group(), m.start(), m.end()) for m in WORD.finditer(text)]


class WordAligner(Protocol):
    def align(self, source: list[str], target: list[str]) -> set[tuple[int, int]]:
        """Pairs (source word index, target word index) that mean the same."""
        ...


class BertAligner:
    """The fine-tuned multilingual BERT, loaded on first use (and kept: about 0.7 GB)."""

    def __init__(self, model: str = MODEL, revision: str = REVISION, cache_dir: str | None = None) -> None:
        self._name, self._revision, self._cache_dir = model, revision, cache_dir
        self._model: Any = None
        self._tokenizer: Any = None

    def _load(self) -> None:
        if self._model is not None:
            return
        from transformers import AutoTokenizer, BertModel

        self._tokenizer = AutoTokenizer.from_pretrained(self._name, revision=self._revision, cache_dir=self._cache_dir)
        self._model = BertModel.from_pretrained(self._name, revision=self._revision, cache_dir=self._cache_dir)
        self._model.eval()

    def _encode(self, sentence: list[str]) -> tuple[list[int], list[int]]:
        """Subword ids between [CLS] and [SEP], and the word each subword belongs to."""
        pieces = [self._tokenizer.tokenize(w) for w in sentence]
        owner = [i for i, p in enumerate(pieces) for _ in p][:MAX_SUBWORDS]
        ids = [self._tokenizer.convert_tokens_to_ids(t) for p in pieces for t in p][:MAX_SUBWORDS]
        return [self._tokenizer.cls_token_id, *ids, self._tokenizer.sep_token_id], owner

    def align(self, source: list[str], target: list[str]) -> set[tuple[int, int]]:
        if not source or not target:
            return set()
        self._load()
        import torch

        ids_src, owner_src = self._encode(source)
        ids_tgt, owner_tgt = self._encode(target)
        if not owner_src or not owner_tgt:
            return set()
        with torch.no_grad():
            out_src = self._model(torch.tensor([ids_src]), output_hidden_states=True).hidden_states[LAYER][0, 1:-1]
            out_tgt = self._model(torch.tensor([ids_tgt]), output_hidden_states=True).hidden_states[LAYER][0, 1:-1]
            scores = out_src @ out_tgt.T
            both = (torch.softmax(scores, dim=-1) > THRESHOLD) & (torch.softmax(scores, dim=-2) > THRESHOLD)
        return {(owner_src[i], owner_tgt[j]) for i, j in both.nonzero().tolist()}


class SameWordsAligner:
    """For browser tests: the test stack's translations repeat the English ("[VI] Her commute is long."), so a word
    is aligned with the same word in the translation. No model."""

    def align(self, source: list[str], target: list[str]) -> set[tuple[int, int]]:
        lower = [t.lower() for t in target]
        return {(i, j) for i, w in enumerate(source) for j, t in enumerate(lower) if t == w.lower()}


@dataclass(frozen=True)
class Piece:
    """A chunk's piece of the translation (empty when nothing matched), its code-point range in the translation, and
    whether an editor should look at it."""

    text: str
    target_start: int | None
    target_end: int | None
    unsure: bool


def pieces(source: str, translation: str, chunks: list[tuple[int, int]], aligner: WordAligner) -> list[Piece]:
    """
    Each chunk's piece of the translation. A piece is one continuous stretch, from the first to the last translated
    word aligned with the chunk's words. It's marked unsure ("worth a look") when nothing matched, when it overlaps
    another chunk's piece, or when fewer than half of its words were matched (a scattered match). A piece missing an
    edge word (one syllable of "sử dụng", say) isn't caught here: it's the commonest small error, and too common for a
    rule to single out (ADR 0037).
    """
    src, tgt = words(source), words(translation)
    pairs = aligner.align([w.text for w in src], [w.text for w in tgt])
    matched: dict[int, set[int]] = {}
    for i, j in pairs:
        matched.setdefault(i, set()).add(j)
    spans: list[tuple[int, int, int] | None] = []
    for start, end in chunks:
        targets = set().union(*(matched.get(i, set()) for i, w in enumerate(src) if w.start >= start and w.end <= end))
        spans.append((min(targets), max(targets), len(targets)) if targets else None)
    out: list[Piece] = []
    for k, span in enumerate(spans):
        if span is None:
            out.append(Piece("", None, None, True))
            continue
        lo, hi, count = span
        overlaps = any(o is not None and m != k and o[0] <= hi and lo <= o[1] for m, o in enumerate(spans))
        scattered = count * 2 < hi - lo + 1
        a, b = tgt[lo].start, tgt[hi].end
        out.append(Piece(translation[a:b], a, b, overlaps or scattered))
    return out
