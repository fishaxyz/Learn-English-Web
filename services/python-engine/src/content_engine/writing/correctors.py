"""Who corrects the writing and asks the questions: the local language model, or a fixed fake for tests."""

import random
import re
from dataclasses import dataclass, field
from typing import Any, Literal, Protocol

from ..vocab.llm import LanguageModel, LanguageModelError

LEVELS = ("A2", "B1", "B2", "C1")
Verdict = Literal["YES", "PARTLY", "NO"]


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
class Relevance:
    """Whether an answer answers its question, and how to make it answer it better."""

    verdict: Verdict
    feedback: str


@dataclass
class Correction:
    corrected: str
    notes: list[Note] = field(default_factory=list)
    natural: Rewrite = field(default_factory=lambda: Rewrite("", ""))
    academic: Rewrite = field(default_factory=lambda: Rewrite("", ""))
    relevance: Relevance | None = None
    # The teacher's few words at the end, like the note under marked homework.
    comment: str = ""


@dataclass
class Hints:
    """Help for a learner with no ideas: things to write about, words to use, and a way to start."""

    ideas: list[str]
    words: list[str]
    starter: str


class CorrectorError(Exception):
    """The corrector couldn't be reached or answered something unusable."""


class Corrector(Protocol):
    def correct(self, text: str, question: str | None = None) -> Correction: ...

    def question(self, level: str) -> str: ...

    def hints(self, question: str, level: str) -> Hints: ...


SYSTEM = (
    "You are a kind, precise English teacher checking writing by a learner. Explanations are in simple English "
    "(B1 level), one short sentence each, and say the rule, not just the answer."
)

CHANGES: dict[str, Any] = {
    "type": "array",
    "maxItems": 20,
    "items": {
        "type": "object",
        "properties": {
            "original": {"type": "string"},
            "corrected": {"type": "string"},
            "explanation": {"type": "string"},
        },
        "required": ["original", "corrected", "explanation"],
    },
}


def schema(with_question: bool) -> dict[str, Any]:
    props: dict[str, Any] = {
        "corrected": {"type": "string"},
        "changes": CHANGES,
        "natural": {"type": "string"},
        "natural_note": {"type": "string"},
        "academic": {"type": "string"},
        "academic_note": {"type": "string"},
        "comment": {"type": "string"},
    }
    if with_question:
        props |= {"answers": {"enum": ["YES", "PARTLY", "NO"]}, "answer_feedback": {"type": "string"}}
    return {"type": "object", "properties": props, "required": list(props)}


# The learner's text comes last: everything before it is the same each time, so llama.cpp reuses its work on it.
PROMPT = """Check the learner's writing at the end.

1. "corrected": the same text with the FEWEST changes that fix grammar, spelling, punctuation and wrong or \
unnatural word choices (e.g. "make a photo" -> "take a photo"). Keep the learner's meaning, words and style \
wherever they are already correct. If nothing is wrong, copy the text exactly.
2. "changes": one item per change you made: the "original" words, the "corrected" words (empty when a word is \
taken out), and an "explanation" of that exact change.
3. "natural": how a native speaker would say it in everyday conversation; "natural_note": what makes it sound \
natural (one sentence).
4. "academic": the same idea as a writer of an essay or report would put it: formal, precise vocabulary and \
structures (e.g. "help me find" -> "enable me to obtain", "a lot of" -> "a considerable number of"), no \
contractions or slang. Never copy "corrected": change at least the everyday words ("very", "good", "get", \
"help", "a lot") into academic ones. "academic_note": what makes it academic (one sentence).
5. "comment": what a kind teacher writes at the bottom of marked homework: at most 15 words, one thing done \
well and one thing to work on (e.g. "Good ideas! Watch your past tenses."), or praise if there are no mistakes.
Names, numbers and quoted words stay as they are.{question_task}

{question_line}Learner's writing:
{text}"""

QUESTION_TASK = """
6. "answers": does the writing answer the question? YES (fully and on topic), PARTLY (on topic but misses part of \
what was asked, e.g. says what but not why), or NO (off topic). "answer_feedback": one or two sentences to the \
learner: what they did well and what to add or change to answer the question better. Judge the ideas, not the \
grammar. In 3 and 4, the versions answer the question too, keeping the learner's ideas."""

QUESTION_SYSTEM = (
    "You write short, clear writing prompts for English learners. One question, with no answer and no instructions."
)

TOPICS = [
    "daily routines",
    "food and cooking",
    "travel and holidays",
    "work and jobs",
    "studying and school",
    "technology and phones",
    "the environment",
    "health and sport",
    "hobbies and free time",
    "family and friends",
    "city and country life",
    "shopping and money",
    "films, music and books",
    "plans for the future",
    "learning English",
    "the weather and seasons",
]
KINDS = [
    "asks for an opinion and the reasons for it",
    "asks the learner to describe something from their own life",
    "asks the learner to explain how or why something happens",
    "asks the learner to compare two things",
    "asks about a past experience",
    "asks what the learner would do in a situation",
]
LEVEL_HINTS = {
    "A2": "very simple, everyday words; present or past simple; at most 12 words",
    "B1": "everyday words; can ask why; at most 18 words",
    "B2": "can use some abstract ideas; at most 22 words",
    "C1": "can discuss society, trends or arguments; precise vocabulary; at most 28 words",
}


class LlmCorrector:
    """The local language model (llama.cpp, ADR 0007), asked for JSON that follows a schema."""

    def __init__(self, model: LanguageModel, pick: random.Random | None = None) -> None:
        self._model = model
        self._pick = pick or random.Random()  # noqa: S311 - variety, not security

    def correct(self, text: str, question: str | None = None) -> Correction:
        prompt = PROMPT.format(
            text=text,
            question_task=QUESTION_TASK if question else "",
            question_line=f"Question the learner is answering:\n{question}\n\n" if question else "",
        )
        try:
            data = self._model.json(SYSTEM, prompt, schema(bool(question)), max_tokens=1400 if question else 900)
        except LanguageModelError as error:
            raise CorrectorError(str(error)) from None
        return _from_answer(data, text, with_question=bool(question))

    def question(self, level: str) -> str:
        topic, kind = self._pick.choice(TOPICS), self._pick.choice(KINDS)
        prompt = (
            f"Write one question for a CEFR {level} English learner to answer in two to four sentences. "
            f"Topic: {topic}. The question {kind}. Level: {LEVEL_HINTS.get(level, LEVEL_HINTS['B1'])}."
        )
        try:
            data = self._model.json(
                QUESTION_SYSTEM,
                prompt,
                {"type": "object", "properties": {"question": {"type": "string"}}, "required": ["question"]},
                max_tokens=120,
                temperature=0.9,
            )
        except LanguageModelError as error:
            raise CorrectorError(str(error)) from None
        question = _text(data.get("question"), 300)
        if not question:
            raise CorrectorError("no question")
        return question if question.endswith("?") else f"{question.rstrip('.')}?"

    def hints(self, question: str, level: str) -> Hints:
        prompt = (
            f"Question for a CEFR {level} learner:\n{question}\n\n"
            '"ideas": three short questions the learner can ask themselves to find what to say (e.g. "Which app do '
            'you open first in the morning?"). "words": four to six useful words or phrases for answering, at this '
            'level. "starter": the first few words of an answer, ending with "..." (not a whole sentence).'
        )
        try:
            data = self._model.json(HINTS_SYSTEM, prompt, HINTS_SCHEMA, max_tokens=260, temperature=0.6)
        except LanguageModelError as error:
            raise CorrectorError(str(error)) from None
        return _hints_from(data)


HINTS_SYSTEM = (
    "You help English learners who don't know what to write. You give ideas, never a full answer, in simple "
    "English at the learner's level."
)
HINTS_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "ideas": {"type": "array", "minItems": 3, "maxItems": 3, "items": {"type": "string"}},
        "words": {"type": "array", "minItems": 4, "maxItems": 6, "items": {"type": "string"}},
        "starter": {"type": "string"},
    },
    "required": ["ideas", "words", "starter"],
}


def _hints_from(data: dict[str, Any]) -> Hints:
    ideas = [_text(i, 200) for i in data.get("ideas", []) if _text(i, 200)][:3]
    words = [_text(w, 60) for w in data.get("words", []) if _text(w, 60)][:6]
    starter = _text(data.get("starter"), 200)
    if not ideas:
        raise CorrectorError("no ideas")
    return Hints(ideas, words, starter)


def _text(value: object, limit: int = 1200) -> str:
    return value.strip()[:limit] if isinstance(value, str) else ""


def _from_answer(data: dict[str, Any], text: str, with_question: bool) -> Correction:
    notes = [
        Note(_text(c.get("original"), 200), _text(c.get("corrected"), 200), _text(c.get("explanation"), 300))
        for c in data.get("changes", [])
        if isinstance(c, dict)
    ]
    relevance = None
    if with_question:
        verdict = data.get("answers")
        relevance = Relevance(
            verdict=verdict if verdict in ("YES", "PARTLY", "NO") else "PARTLY",
            feedback=_text(data.get("answer_feedback"), 500),
        )
    return Correction(
        corrected=_text(data.get("corrected")) or text,
        notes=[n for n in notes if n.explanation],
        natural=Rewrite(_text(data.get("natural")), _text(data.get("natural_note"), 300)),
        academic=Rewrite(_text(data.get("academic")), _text(data.get("academic_note"), 300)),
        relevance=relevance,
        comment=_text(data.get("comment"), 200),
    )


# The fake knows a handful of mistakes, so browser tests can see every part of the result without a model:
# (pattern, fix, explanation, only when the text contains this word).
FAKE_FIXES: list[tuple[str, str, str, str]] = [
    (r"\bgo\b", "went", "Use the past tense for finished actions.", "yesterday"),
    (r"\bbuyed\b", "bought", "'Buy' is irregular: its past tense is 'bought'.", ""),
    (r"\ba\b(?= [aeiouAEIOU])", "an", "Use 'an' before a vowel sound.", ""),
    (r"\bmake a photo\b", "take a photo", "In English we 'take' a photo.", ""),
]

FAKE_QUESTIONS = {
    "A2": ["What do you usually eat for breakfast?", "What did you do last weekend?"],
    "B1": ["What is your favourite season, and why?", "Why do people like travelling?"],
    "B2": ["Is it better to live in a city or in the country? Why?", "How has technology changed how we study?"],
    "C1": ["Should governments tax sugary drinks? Discuss.", "What makes a city a good place to live?"],
}
SMALL = {"what", "why", "how", "do", "you", "your", "is", "it", "the", "a", "to", "in", "or", "and", "of", "people"}


class FakeCorrector:
    """Fixed answers for tests: a few known mistakes, marked rewrites, and questions from a list."""

    def __init__(self) -> None:
        self._asked = 0

    def correct(self, text: str, question: str | None = None) -> Correction:
        corrected = text
        notes: list[Note] = []
        for pattern, fix, why, needs in FAKE_FIXES:
            if needs and needs not in text.lower():
                continue
            match = re.search(pattern, corrected)
            if match:
                corrected = corrected[: match.start()] + fix + corrected[match.end() :]
                notes.append(Note(match.group(0), fix, why))
        base = corrected.rstrip(".!? ")
        relevance = None
        if question:
            # On topic when the answer shares a content word with the question.
            asked = {w for w in re.findall(r"[a-z]+", question.lower()) if w not in SMALL and len(w) > 2}
            said = set(re.findall(r"[a-z]+", text.lower()))
            on_topic = bool(asked & said)
            relevance = Relevance(
                "YES" if on_topic else "NO",
                "You answer the question clearly." if on_topic else "Your answer is about something else.",
            )
        return Correction(
            corrected=corrected,
            notes=notes,
            natural=Rewrite(f"{base}, you know.", "Everyday speech adds small friendly phrases."),
            academic=Rewrite(f"{base}, as noted.", "Academic writing is formal and precise."),
            relevance=relevance,
            comment="Good try! Check your verbs." if notes else "Excellent work!",
        )

    def question(self, level: str) -> str:
        options = FAKE_QUESTIONS.get(level, FAKE_QUESTIONS["B1"])
        self._asked += 1
        return options[(self._asked - 1) % len(options)]

    def hints(self, question: str, level: str) -> Hints:
        return Hints(
            ideas=["What do you do first?", "Who is with you?", "How does it make you feel?"],
            words=["usually", "because", "my favourite"],
            starter="I usually...",
        )
