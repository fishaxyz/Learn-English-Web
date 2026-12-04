"""Auto Create Lesson (ADR 0029): the local language model writes a reading lesson's passage.

A 14B model on a CPU writes much better in small, checked steps than in one long answer, so: first an outline (a
title, a one-sentence summary and one main point per paragraph), then each paragraph on its own, with the plan and the
paragraph before it for context. Each paragraph is checked (length, no exam names) and asked again when it fails. The
API checks again before the passage becomes the draft's script; an editor reviews everything before publishing.
"""

import logging
import random
import re
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any

from ..vocab.llm import LanguageModel, LanguageModelError
from ..writing.correctors import NOT_AN_EXAM, refers_to_exam

# Paragraphs per length: about 100 to 115 words each.
PARAGRAPHS = {400: 4, 600: 5, 800: 7}
TRIES = 3

LEVEL_STYLE = {
    "A2": "very simple, common words; short sentences; present and past simple",
    "B1": "everyday words with a few less common ones; mostly simple and compound sentences",
    "B2": "a good range of vocabulary, some abstract ideas, complex sentences and linking words",
    "C1": "precise, academic vocabulary, varied complex sentences, hedging and nuanced argument",
}
EXAM_STYLE = (
    "Formal, academic register, like a magazine or textbook article in an academic reading test: each paragraph "
    "develops one distinct idea that a reader could match to a heading, with specific details (names, places, dates, "
    "figures) that questions can be asked about."
)
GENERAL_STYLE = "A clear, engaging article for a general reader, with everyday examples and a little story."
TOPICS = [
    "how animals navigate",
    "the history of an everyday object",
    "sleep and memory",
    "cities and green spaces",
    "the science of cooking",
    "an unusual job",
    "learning languages",
    "inventions that changed travel",
    "ocean life",
    "music and the brain",
    "food waste",
    "a famous bridge or building",
]

SYSTEM = (
    "You write original reading passages for English learners: accurate, well organised and interesting. Use "
    "well-established, general facts; don't invent precise statistics or quotes, and never name real living private "
    "people." + NOT_AN_EXAM
)

OUTLINE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "summary": {"type": "string"},
        "paragraphs": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["title", "summary", "paragraphs"],
}
PARAGRAPH_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {"text": {"type": "string"}},
    "required": ["text"],
}


@dataclass
class Written:
    title: str
    summary: str
    paragraphs: list[str]


class WritingError(Exception):
    """The model couldn't write a usable passage (down, or nothing usable after the tries)."""


def _words(text: str) -> int:
    return len(text.split())


def _clean(value: object, limit: int) -> str:
    return " ".join(value.split())[:limit] if isinstance(value, str) else ""


def outline_prompt(topic: str, level: str, count: int, exam_style: bool, avoid: Sequence[str]) -> str:
    prompt = (
        f"Plan an original reading passage for CEFR {level} English learners about: {topic}.\n"
        f"Style: {EXAM_STYLE if exam_style else GENERAL_STYLE}\n"
        f'"title": a short, engaging title (at most 10 words).\n'
        f'"summary": one sentence saying what the passage is about.\n'
        f'"paragraphs": exactly {count} items, one per paragraph, in order: the main point of that paragraph and the '
        "concrete details it will give. No two paragraphs make the same point."
    )
    if avoid:
        prompt += "\nThe title must be different from these lessons the site already has:\n" + "\n".join(
            f"- {t}" for t in list(avoid)[:30]
        )
    return prompt


def paragraph_prompt(written: Written, plan: Sequence[str], index: int, level: str, per: int) -> str:
    steps = "\n".join(f"{n + 1}. {p}" for n, p in enumerate(plan))
    before = f"\nThe paragraph before it:\n{written.paragraphs[-1]}\n" if written.paragraphs else ""
    return (
        f'Passage: "{written.title}". Plan:\n{steps}\n{before}\n'
        f"Write paragraph {index + 1} of {len(plan)}: {plan[index]}\n"
        f"About {per} words, for a CEFR {level} learner: {LEVEL_STYLE.get(level, LEVEL_STYLE['B1'])}. "
        'Only the paragraph\'s text in "text": no heading, no number, no letter.'
    )


def write_lesson(
    model: LanguageModel,
    topic: str | None,
    level: str,
    words: int,
    exam_style: bool,
    avoid: Sequence[str],
    log: logging.Logger,
    keep_alive: Callable[[], None] = lambda: None,
    pick: random.Random | None = None,
) -> Written:
    """The passage, paragraph by paragraph. Raises WritingError when the model is down or never gets it right."""
    count = PARAGRAPHS.get(words, 5)
    per = round(words / count)
    subject = topic or (pick or random.Random()).choice(TOPICS)  # noqa: S311 - variety, not security
    try:
        plan_data = model.json(
            SYSTEM, outline_prompt(subject, level, count, exam_style, avoid), OUTLINE_SCHEMA, 700, temperature=0.8
        )
    except LanguageModelError as error:
        raise WritingError(str(error)) from None
    title = _clean(plan_data.get("title"), 120)
    summary = _clean(plan_data.get("summary"), 400)
    plan = [_clean(p, 400) for p in plan_data.get("paragraphs", []) if _clean(p, 400)][:count]
    if not title or refers_to_exam(title) or len(plan) < 2:
        raise WritingError("no usable outline")
    written = Written(title, "" if refers_to_exam(summary) else summary, [])
    for index in range(len(plan)):
        keep_alive()  # the model is slow on a CPU: keep the job claimed between paragraphs
        best = ""
        for _ in range(TRIES):
            try:
                data = model.json(
                    SYSTEM,
                    paragraph_prompt(written, plan, index, level, per),
                    PARAGRAPH_SCHEMA,
                    per * 3 + 200,
                    temperature=0.7,
                )
            except LanguageModelError as error:
                raise WritingError(str(error)) from None
            text = _clean(data.get("text"), 3000)
            text = re.sub(r"^(paragraph\s*)?[A-Z0-9][.):]\s+", "", text, flags=re.IGNORECASE)  # a stray "A." / "1)"
            if not text or refers_to_exam(text):
                continue
            if 0.6 * per <= _words(text) <= 1.6 * per:
                best = text
                break
            best = best or text  # too short or long: kept only if nothing better comes
        if best:
            written.paragraphs.append(best)
        log.info("lesson paragraph written", extra={"paragraph": index + 1, "of": len(plan), "ok": bool(best)})
    if len(written.paragraphs) < 2:
        raise WritingError("too few usable paragraphs")
    return written


def fake_lesson(topic: str | None, level: str, words: int) -> Written:
    """Fixed text for the browser tests (TRANSLATION_PROVIDER=fake): no model is called."""
    subject = topic or "bees"
    count = PARAGRAPHS.get(words, 5)
    paragraphs = [
        f"This is paragraph {n + 1} about {subject}. People have studied {subject} for many years, and they "
        f"still find new and surprising things. Here is one more fact for {level} readers to learn and remember."
        for n in range(count)
    ]
    return Written(f"A Short Reading About {subject.title()}", f"A {level} reading about {subject}.", paragraphs)


def result_of(written: Written, ai: bool) -> dict[str, object]:
    return {"ai": ai, "title": written.title, "summary": written.summary, "paragraphs": written.paragraphs}
