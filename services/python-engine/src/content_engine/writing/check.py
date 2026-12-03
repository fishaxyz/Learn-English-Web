"""Checks a learner's writing (ADR 0026), up to 300 words, a paragraph at a time.

The corrector (the language model) rewrites the text with as few changes as possible and says why. It's never
trusted to say *where* a change is: ERRANT compares the learner's words with the corrected ones (both read by
spaCy), so every issue sits on the exact words and has a type ("verb tense", "article"…). Words no English word
list knows are flagged as possible spelling mistakes even when the model missed them. Reviewing the whole text
(the teacher's comment; does it answer the question?) and the natural and academic versions are separate steps.

Positions are Unicode code points into the learner's text (AGENTS.md §5.2), end exclusive.
"""

import re
from dataclasses import dataclass
from functools import cache
from threading import Lock
from typing import Any

from wordfreq import zipf_frequency

from .correctors import Correction, Corrector, Note, Review, Rewrites

# Both modes: up to 300 words in all (and so in any one paragraph).
MAX_WORDS = 300
MAX_CHARS = 2400
MAX_QUESTION_CHARS = 300

GRAMMAR, WORD_CHOICE, SPELLING, PUNCTUATION = "GRAMMAR", "WORD_CHOICE", "SPELLING", "PUNCTUATION"

# ERRANT's error types, in a learner's words.
LABELS = {
    "ADJ": "Adjective",
    "ADJ:FORM": "Adjective form",
    "ADV": "Adverb",
    "CONJ": "Linking word",
    "CONTR": "Contraction",
    "DET": "Article or determiner",
    "MORPH": "Word form",
    "NOUN": "Noun",
    "NOUN:INFL": "Noun form",
    "NOUN:NUM": "Singular or plural",
    "NOUN:POSS": "Possessive",
    "ORTH": "Capital letters and spacing",
    "OTHER": "Wording",
    "PART": "Small word after a verb",
    "PREP": "Preposition",
    "PRON": "Pronoun",
    "PUNCT": "Punctuation",
    "SPELL": "Spelling",
    "UNK": "Unclear",
    "VERB": "Verb",
    "VERB:FORM": "Verb form",
    "VERB:INFL": "Verb form",
    "VERB:SVA": "Subject-verb agreement",
    "VERB:TENSE": "Verb tense",
    "WO": "Word order",
}

# What to say when the model gave no reason for a change.
REASONS = {
    "DET": "This noun needs a different article or determiner (a, an, the, this…).",
    "PREP": "This word usually goes with a different preposition.",
    "VERB:SVA": "The verb must agree with its subject (he goes, they go).",
    "VERB:TENSE": "The time of the action needs a different tense.",
    "VERB:FORM": "After this word, the verb takes a different form (to go, going, gone).",
    "VERB:INFL": "This verb has an irregular form.",
    "NOUN:NUM": "Check whether this noun should be singular or plural.",
    "SPELL": "This word is spelt differently.",
    "ORTH": "Check capital letters and spaces.",
    "PUNCT": "The punctuation here helps the reader follow the sentence.",
    "WO": "English puts these words in a different order.",
}
DEFAULT_REASON = "This sounds more correct and natural in English."
LEXICAL = {"NOUN", "VERB", "ADJ", "ADV", "OTHER"}


class TooLong(ValueError):
    pass


@dataclass
class Issue:
    start: int
    end: int
    original: str
    suggestion: str
    category: str
    label: str
    explanation: str
    # Where the fix sits in the corrected text (start == end when words were taken out); None for a word to check.
    fix_start: int | None = None
    fix_end: int | None = None

    def as_result(self) -> dict[str, object]:
        return {
            "start": self.start,
            "end": self.end,
            "fixStart": self.fix_start,
            "fixEnd": self.fix_end,
            "original": self.original,
            "suggestion": self.suggestion,
            "category": self.category,
            "label": self.label,
            "explanation": self.explanation,
        }


@cache
def _annotator() -> Any:
    import errant
    import spacy

    return errant.load("en", spacy.load("en_core_web_sm", disable=["ner"]))


# spaCy and ERRANT share caches: one sentence at a time (each takes milliseconds; the model is the slow part).
_lock = Lock()


def clean(text: str) -> str:
    """One line, single spaces: what's checked and what positions point into."""
    return re.sub(r"\s+", " ", text).strip()


def valid_text(text: str) -> str:
    """The learner's text, tidied; ValueError when empty, TooLong over the limit."""
    tidy = clean(text)
    if not tidy:
        raise ValueError("empty")
    if len(tidy) > MAX_CHARS or len(tidy.split(" ")) > MAX_WORDS:
        raise TooLong(f"at most {MAX_WORDS} words")
    return tidy


def valid_question(question: str | None) -> str | None:
    return clean(question or "")[:MAX_QUESTION_CHARS] or None


def check_writing(text: str, corrector: Corrector) -> dict[str, object]:
    """One paragraph's mistakes, each on the learner's exact words."""
    paragraph = valid_text(text)
    correction = corrector.correct(paragraph)
    corrected = clean(correction.corrected) or paragraph
    with _lock:
        issues = _issues(paragraph, corrected, correction)
    return {
        "original": paragraph,
        "corrected": corrected,
        "isCorrect": not issues,
        "issues": [i.as_result() for i in issues],
    }


def review_writing(text: str, corrector: Corrector, question: str | None = None) -> dict[str, object]:
    """The whole text: the teacher's comment, and whether an answer answers its question."""
    review: Review = corrector.review(valid_text(text), valid_question(question))
    relevance = review.relevance if question else None
    return {
        "comment": review.comment,
        "relevance": {"verdict": relevance.verdict, "feedback": relevance.feedback} if relevance else None,
    }


def rewrite_writing(text: str, corrector: Corrector, question: str | None = None) -> dict[str, object]:
    """A paragraph said naturally and academically."""
    paragraph = valid_text(text)
    rewrites: Rewrites = corrector.rewrite(paragraph, valid_question(question))
    return {
        "natural": {"text": clean(rewrites.natural.text) or paragraph, "note": rewrites.natural.note},
        "academic": {"text": clean(rewrites.academic.text) or paragraph, "note": rewrites.academic.note},
    }


def _issues(sentence: str, corrected: str, correction: Correction) -> list[Issue]:
    annotator = _annotator()
    orig = annotator.parse(sentence, tokenise=True)
    issues: list[Issue] = []
    if corrected != sentence:
        fixed = annotator.parse(corrected, tokenise=True)
        for edit in annotator.annotate(orig, fixed):
            if edit.type == "noop":
                continue
            start, end = _span(orig, edit.o_start, edit.o_end, len(sentence))
            fix_start, fix_end = _span(fixed, edit.c_start, edit.c_end, len(corrected))
            issues.append(
                Issue(
                    start=start,
                    end=end,
                    original=sentence[start:end],
                    suggestion=edit.c_str,
                    category=_category(edit.type),
                    label=_label(edit.type, edit.o_toks if edit.o_toks else edit.c_toks),
                    explanation=_reason(edit.type, edit.o_str, edit.c_str, correction.notes),
                    fix_start=fix_start,
                    fix_end=fix_end,
                )
            )
    covered = [(i.start, i.end) for i in issues]
    for token in orig:
        if not _unknown_word(token):
            continue
        start, end = token.idx, token.idx + len(token.text)
        if any(a <= start < b or (a == b == start) for a, b in covered):
            continue
        issues.append(
            Issue(
                start=start,
                end=end,
                original=token.text,
                suggestion="",
                category=SPELLING,
                label="Check the spelling",
                explanation="We couldn't find this word in English word lists. Check how it's spelt.",
            )
        )
    return sorted(issues, key=lambda i: (i.start, i.end))


def _span(doc: Any, o_start: int, o_end: int, length: int) -> tuple[int, int]:
    """Token positions → character positions. A missing word sits where it should go (start == end)."""
    if o_end > o_start:
        last = doc[o_end - 1]
        return doc[o_start].idx, last.idx + len(last.text)
    at = doc[o_start].idx if o_start < len(doc) else length
    return at, at


def _parts(error_type: str) -> tuple[str, str]:
    op, _, kind = error_type.partition(":")
    return op, kind


def _category(error_type: str) -> str:
    op, kind = _parts(error_type)
    if kind in ("SPELL", "ORTH"):
        return SPELLING
    if kind == "PUNCT":
        return PUNCTUATION
    if op == "R" and kind in LEXICAL:
        return WORD_CHOICE
    return GRAMMAR


# A word added or taken away is named by what it is ("for" → preposition), not by ERRANT's guess at the error.
WORD_TYPES = {
    "ADP": "preposition",
    "DET": "article or determiner",
    "PRON": "pronoun",
    "AUX": "helping verb",
    "VERB": "verb",
    "NOUN": "noun",
    "ADJ": "adjective",
    "ADV": "adverb",
    "CCONJ": "linking word",
    "SCONJ": "linking word",
    "PART": "small word",
    "PUNCT": "punctuation",
}


# spaCy can misread small words in a broken sentence ("help me for find": "for" as a verb); these never change.
SMALL_WORDS = {
    **dict.fromkeys(
        [
            "about",
            "above",
            "across",
            "after",
            "against",
            "along",
            "among",
            "around",
            "at",
            "before",
            "behind",
            "below",
            "beside",
            "between",
            "by",
            "down",
            "during",
            "for",
            "from",
            "in",
            "inside",
            "into",
            "near",
            "of",
            "off",
            "on",
            "onto",
            "out",
            "over",
            "through",
            "to",
            "toward",
            "towards",
            "under",
            "until",
            "up",
            "upon",
            "with",
            "within",
            "without",
        ],
        "preposition",
    ),
    **dict.fromkeys(["a", "an", "the"], "article"),
}


def _word_type(token: Any) -> str:
    return SMALL_WORDS.get(token.lower_) or WORD_TYPES.get(token.pos_, "")


def _label(error_type: str, tokens: Any) -> str:
    op, kind = _parts(error_type)
    if op in ("M", "U"):
        kinds = {_word_type(t) for t in tokens} - {""}
        what = kinds.pop() if len(kinds) == 1 else "word"
        return f"{'Missing' if op == 'M' else 'Extra'} {what}"
    return LABELS.get(kind, "Wording")


def _reason(error_type: str, o_str: str, c_str: str, notes: list[Note]) -> str:
    """The model's reason for this change when one matches it (the closest one), otherwise one for its type."""
    o, c = o_str.lower(), c_str.lower()
    best: tuple[int, str] | None = None
    for note in notes:
        no, nc = note.original.lower(), note.corrected.lower()
        if (no, nc) == (o, c):
            return note.explanation
        # Whole words only: "a" must not match inside "many".
        if (not c or _has_words(nc, c)) and (not o or _has_words(no, o)) and (o or c):
            size = len(no) + len(nc)
            if best is None or size < best[0]:
                best = (size, note.explanation)
    if best:
        return best[1]
    _, kind = _parts(error_type)
    return REASONS.get(kind, DEFAULT_REASON)


def _has_words(text: str, words: str) -> bool:
    return re.search(rf"(?<!\w){re.escape(words)}(?!\w)", text) is not None


def _unknown_word(token: Any) -> bool:
    text: str = token.text
    if not text.isalpha() or len(text) < 2 or token.pos_ == "PROPN" or (text[0].isupper() and token.i > 0):
        return False
    return zipf_frequency(text.lower(), "en") == 0
