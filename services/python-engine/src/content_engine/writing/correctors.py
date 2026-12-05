"""The AI behind the Writing check (ADR 0026): the local language model, or a fixed fake for tests.

The work is split so long writing comes back a paragraph at a time: `correct` marks one paragraph's mistakes,
`review` judges the whole text (does it answer the question? the teacher's comment), and `rewrite` writes the
natural and academic versions of one paragraph only when the learner asks. `question` and `hints` help them start.
The writing bank (ADR 0027) uses `question`, `hints` and `samples` ahead of time, through the worker.
"""

import random
import re
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any, Literal, Protocol

from ..vocab.llm import LanguageModel, LanguageModelError

LEVELS = ("A2", "B1", "B2", "C1")
LANGUAGES = {"vi": "Vietnamese", "fr": "French", "de": "German"}
Verdict = Literal["YES", "PARTLY", "NO"]


@dataclass
class Note:
    """The model's own words about one change: what it replaced, with what, and why."""

    original: str
    corrected: str
    explanation: str


@dataclass
class Correction:
    corrected: str
    notes: list[Note] = field(default_factory=list)


@dataclass
class Rewrite:
    text: str
    note: str


@dataclass
class Rewrites:
    natural: Rewrite
    academic: Rewrite


@dataclass
class Relevance:
    """Whether an answer answers its question, and how to make it answer it better."""

    verdict: Verdict
    feedback: str


@dataclass
class Review:
    """The teacher's view of the whole text: the comment at the bottom, and (for an answer) the verdict."""

    comment: str
    relevance: Relevance | None = None


@dataclass
class Translated:
    text: str
    translation: str


@dataclass
class Structure:
    """A sentence pattern worth using ("Not only ... but also ..."), an example for this question, translated."""

    pattern: str
    example: str
    translation: str


@dataclass
class Hints:
    """Help for a learner with no ideas: things to think about, words and structures to use, a way to start."""

    ideas: list[str]
    words: list[Translated]
    structures: list[Structure]
    starter: Translated


class CorrectorError(Exception):
    """The model couldn't be reached or answered something unusable."""


class Corrector(Protocol):
    def correct(self, text: str) -> Correction: ...

    def review(self, text: str, question: str | None) -> Review: ...

    def rewrite(self, text: str, question: str | None) -> Rewrites: ...

    def question(self, level: str, topic: str | None = None, avoid: Sequence[str] = ()) -> str: ...

    def hints(self, question: str, level: str, language: str) -> Hints: ...

    def samples(self, question: str, level: str) -> Rewrites: ...


TEACHER = (
    "You are a kind, precise English teacher marking writing by a learner. Explanations are in simple English "
    "(B1 level), one short sentence each, and say the rule, not just the answer."
)

CORRECT_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "corrected": {"type": "string"},
        "changes": {
            "type": "array",
            "maxItems": 40,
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
    },
    "required": ["corrected", "changes"],
}

# The learner's text comes last: everything before it is the same each time, so llama.cpp reuses its work on it.
CORRECT_PROMPT = """Mark the learner's writing at the end.

1. "corrected": the same text with the FEWEST changes that fix grammar, spelling, punctuation and wrong or \
unnatural word choices (e.g. "make a photo" -> "take a photo"). Keep the learner's meaning, words and style \
wherever they are already correct. If nothing is wrong, copy the text exactly.
2. "changes": one item per change you made: the "original" words, the "corrected" words (empty when a word is \
taken out), and an "explanation" of that exact change.
Names, numbers and quoted words stay as they are.

Learner's writing:
{text}"""

REVIEW_PROMPT = """Read the learner's writing at the end{about}.

"comment": what a kind teacher writes at the bottom of marked homework: at most 20 words, one thing done well \
and one thing to work on (e.g. "Good ideas! Watch your past tenses."), or praise if it is excellent.{question_task}

{question_line}Learner's writing:
{text}"""

QUESTION_TASK = """
"answers": does the writing answer the question? YES (fully and on topic), PARTLY (on topic but misses part of \
what was asked, e.g. says what but not why), or NO (off topic). "answer_feedback": one or two sentences to the \
learner: what they did well and what to add or change to answer the question better. Judge the ideas, not the \
grammar."""

REWRITE_PROMPT = """Rewrite the learner's writing at the end in two ways, keeping their ideas{about}.

"natural": how a native speaker would say it in everyday English; "natural_note": what makes it sound natural \
(one sentence).
"academic": as a writer of an essay or report would put it: formal, precise vocabulary and structures (e.g. \
"help me find" -> "enable me to obtain", "a lot of" -> "a considerable number of"), no contractions or slang. \
Never copy the learner's text: change at least the everyday words ("very", "good", "get", "help", "a lot") into \
academic ones. "academic_note": what makes it academic (one sentence).

{question_line}Learner's writing:
{text}"""


def _question_line(question: str | None) -> str:
    return f"Question the learner is answering:\n{question}\n\n" if question else ""


def review_schema(with_question: bool) -> dict[str, Any]:
    props: dict[str, Any] = {"comment": {"type": "string"}}
    if with_question:
        props |= {"answers": {"enum": ["YES", "PARTLY", "NO"]}, "answer_feedback": {"type": "string"}}
    return {"type": "object", "properties": props, "required": list(props)}


REWRITE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {k: {"type": "string"} for k in ("natural", "natural_note", "academic", "academic_note")},
    "required": ["natural", "natural_note", "academic", "academic_note"],
}

# The site's questions are its own (the owner's rule): nothing from, or naming, a real exam such as IELTS.
NOT_AN_EXAM = (
    " Everything you write is your own: never copy or adapt a question from a real or published exam (IELTS, TOEFL, "
    "Cambridge or any other), never name an exam, band scores or marking, and don't use exam instructions such as "
    '"To what extent do you agree or disagree?".'
)
EXAM = re.compile(
    r"\b(ielts|toefl|toeic|cambridge (english|exams?|assessment)|fce|cae|cpe|pte academic|band scores?"
    r"|(writing |speaking )?task [12]|to what extent do you agree|discuss both (these |the )?views"
    r"|advantages outweigh)\b",
    re.IGNORECASE,
)


def refers_to_exam(text: str) -> bool:
    """Names a real exam (IELTS, TOEFL, Cambridge…) or uses one of its stock instructions."""
    return bool(EXAM.search(text))


QUESTION_SYSTEM = (
    "You write short, clear writing prompts for English learners. One question, with no answer and no instructions."
    + NOT_AN_EXAM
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

HINTS_SYSTEM = (
    "You help English learners who don't know what to write. You give ideas, words and sentence patterns, never a "
    "full answer. Translations are short, natural and accurate." + NOT_AN_EXAM
)
TRANSLATED: dict[str, Any] = {
    "type": "object",
    "properties": {"text": {"type": "string"}, "translation": {"type": "string"}},
    "required": ["text", "translation"],
}
HINTS_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "ideas": {"type": "array", "minItems": 3, "maxItems": 3, "items": {"type": "string"}},
        "words": {"type": "array", "minItems": 8, "maxItems": 10, "items": TRANSLATED},
        "structures": {
            "type": "array",
            "minItems": 3,
            "maxItems": 4,
            "items": {
                "type": "object",
                "properties": {
                    "pattern": {"type": "string"},
                    "example": {"type": "string"},
                    "translation": {"type": "string"},
                },
                "required": ["pattern", "example", "translation"],
            },
        },
        "starter": TRANSLATED,
    },
    "required": ["ideas", "words", "structures", "starter"],
}
HINTS_PROMPT = """Question for a CEFR {level} learner:
{question}

Help them write an answer. Translations are in {language}.
"ideas": three short questions the learner can ask themselves to find what to say.
"words": eight to ten useful words, phrases or collocations for answering, a little above this level to make \
the answer impressive (e.g. "a great way to unwind"), each with its "translation".
"structures": three or four impressive sentence structures that suit THIS question, chosen from kinds such as \
conditionals, cleft sentences, inversion, comparison, contrast, cause and effect, or relative clauses (pick what \
fits; vary them): the "pattern" with "..." for the learner's words, an "example" sentence using it about this \
question, and the example's "translation".
"starter": the first few words of an answer ending with "..." (not a whole sentence), and its "translation"."""

SAMPLES_SYSTEM = (
    "You write model answers for English learners to learn from: clear, well organised and natural, with ideas "
    "a real person would give." + NOT_AN_EXAM
)
SAMPLES_PROMPT = """Question for a CEFR {level} learner:
{question}

Write two model answers to it, each about {words} words, that answer the question fully with reasons and examples.
"natural": how a confident native speaker would answer in everyday English: natural phrases and collocations, \
contractions are fine. "natural_note": what makes it sound natural (one sentence).
"academic": the same kind of ideas as a formal essay paragraph: precise vocabulary, varied structures, linking \
words, no contractions or slang. "academic_note": what makes it academic (one sentence).
Use words a {level} learner can follow, a little above their level so there is something to learn."""
SAMPLE_WORDS = {"A2": (60, 80), "B1": (90, 120), "B2": (130, 170), "C1": (170, 220)}


class LlmCorrector:
    """The local language model (llama.cpp, ADR 0007), asked for JSON that follows a schema."""

    def __init__(
        self, model: LanguageModel, pick: random.Random | None = None, correct_model: LanguageModel | None = None
    ) -> None:
        self._model = model
        # Correcting may use a model of its own (ADR 0041: Qwen3-4B); without one, the same model as the rest.
        self._correct_model = correct_model or model
        self._pick = pick or random.Random()  # noqa: S311 - variety, not security

    def _json(
        self,
        system: str,
        prompt: str,
        schema: dict[str, Any],
        tokens: int,
        temp: float = 0.2,
        model: LanguageModel | None = None,
    ) -> Any:
        try:
            return (model or self._model).json(system, prompt, schema, max_tokens=tokens, temperature=temp)
        except LanguageModelError as error:
            raise CorrectorError(str(error)) from None

    def correct(self, text: str) -> Correction:
        # Room for a corrected copy and a note per change: a few tokens a word, plus the notes.
        tokens = 400 + len(text.split()) * 6
        data = self._json(TEACHER, CORRECT_PROMPT.format(text=text), CORRECT_SCHEMA, tokens, model=self._correct_model)
        return _correction_from(data, text)

    def review(self, text: str, question: str | None) -> Review:
        prompt = REVIEW_PROMPT.format(
            text=text,
            about=", an answer to the question" if question else "",
            question_task=QUESTION_TASK if question else "",
            question_line=_question_line(question),
        )
        return _review_from(self._json(TEACHER, prompt, review_schema(bool(question)), 300), bool(question))

    def rewrite(self, text: str, question: str | None) -> Rewrites:
        prompt = REWRITE_PROMPT.format(
            text=text, about=" (it answers the question)" if question else "", question_line=_question_line(question)
        )
        data = self._json(TEACHER, prompt, REWRITE_SCHEMA, 300 + len(text.split()) * 8)
        return _rewrites_from(data, text)

    def question(self, level: str, topic: str | None = None, avoid: Sequence[str] = ()) -> str:
        kind = self._pick.choice(KINDS)
        prompt = (
            f"Write one question for a CEFR {level} English learner to answer in a short paragraph or two. "
            f"Topic: {topic or self._pick.choice(TOPICS)}. The question {kind}. "
            f"Level: {LEVEL_HINTS.get(level, LEVEL_HINTS['B1'])}."
        )
        if avoid:
            # The bank's latest questions for the level: ask something different.
            prompt += "\nIt must be different from these:\n" + "\n".join(f"- {q}" for q in list(avoid)[-30:])
        schema = {"type": "object", "properties": {"question": {"type": "string"}}, "required": ["question"]}
        # One that names an exam or sounds like an exam's instructions is asked again (a couple of times).
        for _ in range(3):
            question = _text(self._json(QUESTION_SYSTEM, prompt, schema, 120, temp=0.9).get("question"), 300)
            if question and not refers_to_exam(question):
                return question if question.endswith("?") else f"{question.rstrip('.')}?"
        raise CorrectorError("no question of our own")

    def hints(self, question: str, level: str, language: str) -> Hints:
        prompt = HINTS_PROMPT.format(question=question, level=level, language=LANGUAGES.get(language, "Vietnamese"))
        return _hints_from(self._json(HINTS_SYSTEM, prompt, HINTS_SCHEMA, 1100, temp=0.6))

    def samples(self, question: str, level: str) -> Rewrites:
        low, high = SAMPLE_WORDS.get(level, SAMPLE_WORDS["B1"])
        prompt = SAMPLES_PROMPT.format(question=question, level=level, words=f"{low} to {high}")
        data = self._json(SAMPLES_SYSTEM, prompt, REWRITE_SCHEMA, 300 + high * 5, temp=0.6)
        natural, academic = _text(data.get("natural"), 3000), _text(data.get("academic"), 3000)
        if not natural or not academic:
            raise CorrectorError("no sample answers")
        if refers_to_exam(natural) or refers_to_exam(academic):
            raise CorrectorError("sample answers mention an exam")
        return Rewrites(
            natural=Rewrite(natural, _text(data.get("natural_note"), 300)),
            academic=Rewrite(academic, _text(data.get("academic_note"), 300)),
        )


def _text(value: object, limit: int = 4000) -> str:
    return value.strip()[:limit] if isinstance(value, str) else ""


def _correction_from(data: dict[str, Any], text: str) -> Correction:
    notes = [
        Note(_text(c.get("original"), 300), _text(c.get("corrected"), 300), _text(c.get("explanation"), 300))
        for c in data.get("changes", [])
        if isinstance(c, dict)
    ]
    return Correction(corrected=_text(data.get("corrected")) or text, notes=[n for n in notes if n.explanation])


def _review_from(data: dict[str, Any], with_question: bool) -> Review:
    relevance = None
    if with_question:
        verdict = data.get("answers")
        relevance = Relevance(
            verdict=verdict if verdict in ("YES", "PARTLY", "NO") else "PARTLY",
            feedback=_text(data.get("answer_feedback"), 500),
        )
    return Review(comment=_text(data.get("comment"), 200), relevance=relevance)


def _rewrites_from(data: dict[str, Any], text: str) -> Rewrites:
    return Rewrites(
        natural=Rewrite(_text(data.get("natural")) or text, _text(data.get("natural_note"), 300)),
        academic=Rewrite(_text(data.get("academic")) or text, _text(data.get("academic_note"), 300)),
    )


def _translated(value: object, limit: int) -> Translated | None:
    if not isinstance(value, dict):
        return None
    text = _text(value.get("text"), limit)
    return Translated(text, _text(value.get("translation"), limit)) if text else None


def _hints_from(data: dict[str, Any]) -> Hints:
    # Anything naming an exam is left out (the site's hints are its own).
    ideas = [_text(i, 200) for i in data.get("ideas", []) if _text(i, 200) and not refers_to_exam(_text(i, 200))][:3]
    words = [w for w in (_translated(w, 80) for w in data.get("words", [])) if w and not refers_to_exam(w.text)][:10]
    structures = [
        Structure(_text(s.get("pattern"), 120), _text(s.get("example"), 300), _text(s.get("translation"), 300))
        for s in data.get("structures", [])
        if isinstance(s, dict)
        and _text(s.get("pattern"), 120)
        and _text(s.get("example"), 300)
        and not refers_to_exam(f"{s.get('pattern')} {s.get('example')}")
    ][:4]
    starter = _translated(data.get("starter"), 200) or Translated("", "")
    if not ideas:
        raise CorrectorError("no ideas")
    return Hints(ideas, words, structures, starter)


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
    """Fixed answers for tests: a few known mistakes, marked rewrites, questions from a list."""

    def __init__(self) -> None:
        self._asked = 0

    def correct(self, text: str) -> Correction:
        corrected = text
        notes: list[Note] = []
        for pattern, fix, why, needs in FAKE_FIXES:
            if needs and needs not in text.lower():
                continue
            match = re.search(pattern, corrected)
            if match:
                corrected = corrected[: match.start()] + fix + corrected[match.end() :]
                notes.append(Note(match.group(0), fix, why))
        return Correction(corrected=corrected, notes=notes)

    def review(self, text: str, question: str | None) -> Review:
        relevance = None
        if question:
            # On topic when the answer shares a content word with the question.
            asked = {w for w in re.findall(r"[a-z]+", question.lower()) if w not in SMALL and len(w) > 2}
            on_topic = bool(asked & set(re.findall(r"[a-z]+", text.lower())))
            relevance = Relevance(
                "YES" if on_topic else "NO",
                "You answer the question clearly." if on_topic else "Your answer is about something else.",
            )
        mistakes = bool(self.correct(text).notes)
        return Review("Good try! Check your verbs." if mistakes else "Excellent work!", relevance)

    def rewrite(self, text: str, question: str | None) -> Rewrites:
        base = self.correct(text).corrected.rstrip(".!? ")
        return Rewrites(
            natural=Rewrite(f"{base}, you know.", "Everyday speech adds small friendly phrases."),
            academic=Rewrite(f"{base}, as noted.", "Academic writing is formal and precise."),
        )

    def question(self, level: str, topic: str | None = None, avoid: Sequence[str] = ()) -> str:
        options = FAKE_QUESTIONS.get(level, FAKE_QUESTIONS["B1"])
        if topic:
            options = [f"What do you enjoy most about {topic}?", f"How has {topic} changed in your life?", *options]
        if avoid:
            # Like the model, something the bank hasn't got (when the list allows).
            fresh = [q for q in options if q not in avoid]
            if fresh:
                return fresh[0]
        self._asked += 1
        return options[(self._asked - 1) % len(options)]

    def hints(self, question: str, level: str, language: str) -> Hints:
        mark = f"[{language.upper()}]"
        return Hints(
            ideas=["What do you do first?", "Who is with you?", "How does it make you feel?"],
            words=[Translated(w, f"{mark} {w}") for w in ("usually", "because", "my favourite")],
            structures=[
                Structure("What I enjoy most is ...", "What I enjoy most is a quiet breakfast.", f"{mark} quiet"),
                Structure("Not only ... but also ...", "It is not only tasty but also healthy.", f"{mark} tasty"),
            ],
            starter=Translated("I usually...", f"{mark} I usually..."),
        )

    def samples(self, question: str, level: str) -> Rewrites:
        return Rewrites(
            natural=Rewrite(f"Honestly, I'd say it's great. ({level})", "Everyday words and a friendly tone."),
            academic=Rewrite(f"It can be argued that it is beneficial. ({level})", "Formal words, no contractions."),
        )
