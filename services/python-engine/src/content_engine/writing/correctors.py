"""Who corrects the sentence: the local language model, or a fixed fake for tests (no model, no cost)."""

import re
from dataclasses import dataclass, field
from typing import Any, Protocol

from ..vocab.llm import LanguageModel, LanguageModelError


@dataclass
class Note:
    """The model's own words about one change: what it replaced, with what, and why."""

    original: str
    corrected: str
    explanation: str


@dataclass
class Rewrite:
    text: str
    note: str


@dataclass
class Correction:
    corrected: str
    notes: list[Note] = field(default_factory=list)
    natural: Rewrite = field(default_factory=lambda: Rewrite("", ""))
    academic: Rewrite = field(default_factory=lambda: Rewrite("", ""))


class CorrectorError(Exception):
    """The corrector couldn't be reached or answered something unusable."""


class Corrector(Protocol):
    def correct(self, sentence: str) -> Correction: ...


SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "corrected": {"type": "string"},
        "changes": {
            "type": "array",
            "maxItems": 12,
            "items": {
                "type": "object",
                "properties": {
                    "original": {"type": "string"},
                    "corrected": {"type": "string"},
                    "explanation": {"type": "string"},
                },
                "required": ["original", "corrected", "explanation"],
            },
        },
        "natural": {"type": "string"},
        "natural_note": {"type": "string"},
        "academic": {"type": "string"},
        "academic_note": {"type": "string"},
    },
    "required": ["corrected", "changes", "natural", "natural_note", "academic", "academic_note"],
}

SYSTEM = (
    "You are a kind, precise English teacher checking one sentence written by a learner. Explanations are in "
    "simple English (B1 level), one short sentence each, and say the rule, not just the answer."
)

# The learner's sentence comes last: everything before it is the same each time, so llama.cpp reuses its work on it.
PROMPT = """Check the learner's sentence at the end.

1. "corrected": the same sentence with the FEWEST changes that fix grammar, spelling, punctuation and wrong or \
unnatural word choices (e.g. "make a photo" -> "take a photo"). Keep the learner's meaning, words and style \
wherever they are already correct. If nothing is wrong, copy the sentence exactly.
2. "changes": one item per change you made: the "original" words, the "corrected" words (empty when a word is \
taken out), and an "explanation" of that exact change.
3. "natural": how a native speaker would say it in everyday conversation; "natural_note": what makes it sound \
natural (one sentence).
4. "academic": the same idea as a writer of an essay or report would put it: formal, precise vocabulary and \
structures (e.g. "help me find" -> "enable me to obtain", "a lot of" -> "a considerable number of"), no \
contractions or slang. Never copy "corrected": change at least the everyday words ("very", "good", "get", \
"help", "a lot") into academic ones. "academic_note": what makes it academic (one sentence).
Names, numbers and quoted words stay as they are.

Learner's sentence:
{sentence}"""


class LlmCorrector:
    """The local language model (llama.cpp, ADR 0007), asked for JSON that follows SCHEMA."""

    def __init__(self, model: LanguageModel) -> None:
        self._model = model

    def correct(self, sentence: str) -> Correction:
        try:
            data = self._model.json(SYSTEM, PROMPT.format(sentence=sentence), SCHEMA, max_tokens=900)
        except LanguageModelError as error:
            raise CorrectorError(str(error)) from None
        return _from_answer(data, sentence)


def _text(value: object, limit: int = 600) -> str:
    return value.strip()[:limit] if isinstance(value, str) else ""


def _from_answer(data: dict[str, Any], sentence: str) -> Correction:
    notes = [
        Note(_text(c.get("original"), 200), _text(c.get("corrected"), 200), _text(c.get("explanation"), 300))
        for c in data.get("changes", [])
        if isinstance(c, dict)
    ]
    return Correction(
        corrected=_text(data.get("corrected")) or sentence,
        notes=[n for n in notes if n.explanation],
        natural=Rewrite(_text(data.get("natural")), _text(data.get("natural_note"), 300)),
        academic=Rewrite(_text(data.get("academic")), _text(data.get("academic_note"), 300)),
    )


# The fake knows a handful of mistakes, so browser tests can see every part of the result without a model:
# (pattern, fix, explanation, only when the sentence contains this word).
FAKE_FIXES: list[tuple[str, str, str, str]] = [
    (r"\bgo\b", "went", "Use the past tense for finished actions.", "yesterday"),
    (r"\bbuyed\b", "bought", "'Buy' is irregular: its past tense is 'bought'.", ""),
    (r"\ba\b(?= [aeiouAEIOU])", "an", "Use 'an' before a vowel sound.", ""),
    (r"\bmake a photo\b", "take a photo", "In English we 'take' a photo.", ""),
]


class FakeCorrector:
    """Fixed corrections for tests: a few known mistakes, and marked rewrites."""

    def correct(self, sentence: str) -> Correction:
        corrected = sentence
        notes: list[Note] = []
        for pattern, fix, why, needs in FAKE_FIXES:
            if needs and needs not in sentence.lower():
                continue
            match = re.search(pattern, corrected)
            if match:
                corrected = corrected[: match.start()] + fix + corrected[match.end() :]
                notes.append(Note(match.group(0), fix, why))
        base = corrected.rstrip(".!? ")
        return Correction(
            corrected=corrected,
            notes=notes,
            natural=Rewrite(f"{base}, you know.", "Everyday speech adds small friendly phrases."),
            academic=Rewrite(f"{base}, as noted.", "Academic writing is formal and precise."),
        )
