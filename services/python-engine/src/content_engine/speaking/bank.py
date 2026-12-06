"""The speaking bank's background work (ADR 0042): questions and sample answers drafted ahead of time by Qwen3-14B.

Questions come in three parts: 1 short everyday questions about the learner, 2 a "talk about…" card with a few
prompts, 3 a discussion of wider issues. Each approved question gets a natural and an academic sample answer, written
to be said aloud. Everything comes back as drafts an admin checks in the dashboard.

The small model answers in plain labelled lines ("QUESTION: …", "NATURAL: …"), which it keeps to far more reliably
than a forced JSON shape (ADR 0039); this module reads them.
"""

import random
import re
from collections.abc import Callable, Sequence
from dataclasses import dataclass

from ..vocab.llm import LanguageModel, LanguageModelError
from ..writing.correctors import NOT_AN_EXAM, TOPICS, refers_to_exam


class SpeakingError(Exception):
    """The model couldn't give a usable answer (or isn't reachable)."""


@dataclass(frozen=True)
class Question:
    text: str
    prompts: list[str]


@dataclass(frozen=True)
class Sample:
    text: str
    note: str
    # One line from the model: what the answer argues or chooses, and its main ideas (shown to the next set).
    position: str = ""


QUESTION_SYSTEM = (
    "You write speaking practice questions for English learners: questions a friendly examiner or teacher would ask "
    "out loud, answered by speaking, not writing. One question at a time, with no answer." + NOT_AN_EXAM
)
PARTS = {
    1: (
        "a short, friendly question about the learner's own life, habits or likes (home, work or study, free time, "
        "food, places, people), that can be answered in two to four sentences"
    ),
    2: (
        "a 'talk about' task: one line starting 'Describe' (a person, a place, an object, an event or an experience), "
        "then three or four short prompts saying what to talk about, the last one starting 'and explain'"
    ),
    3: (
        "a discussion question about a wider issue in society that is linked to everyday life, asking for an opinion, "
        "a comparison, a prediction or reasons"
    ),
}
LEVELS = {
    "A2": "very simple, everyday words; at most 12 words in the question",
    "B1": "everyday words; at most 16 words in the question",
    "B2": "some abstract ideas; at most 20 words in the question",
    "C1": "abstract ideas and precise vocabulary; at most 24 words in the question",
}

LANGUAGES = {"vi": "Vietnamese", "fr": "French", "de": "German"}
TRANSLATE_SYSTEM = (
    "You are a professional translator preparing material for English learners. Translate spoken English answers "
    "accurately and naturally, the way a native speaker of the target language would say them out loud. Keep the "
    "meaning, tone and register (relaxed stays relaxed, formal stays formal); keep names as they are."
)

SAMPLES_SYSTEM = (
    "You write model spoken answers for English learners to learn from: what a confident speaker would actually say "
    "out loud, with ideas a real person would give. No headings, lists or stage directions." + NOT_AN_EXAM
)
# How long a spoken answer is, in words: part 1 a few sentences, part 2 a one- to two-minute talk, part 3 a reasoned
# answer. Shorter at A2, longer at C1.
SAMPLE_WORDS = {
    1: {"A2": (25, 45), "B1": (35, 60), "B2": (45, 70), "C1": (55, 85)},
    2: {"A2": (90, 130), "B1": (120, 170), "B2": (150, 210), "C1": (180, 250)},
    3: {"A2": (40, 70), "B1": (60, 100), "B2": (80, 130), "C1": (100, 160)},
}

# Each set of sample answers takes its own way into the question and teaches its own kind of language, so three sets
# give a learner three approaches and as many useful expressions as possible (ADR 0042, update). A question's sets
# draw different angles and toolkits from these pools.
ANGLES = {
    "personal": [
        "tell one specific memory as a short story: when and where it happened, who was there, what you saw and felt",
        "compare then and now: how it was for you as a child or a few years ago, what changed, and why",
        "take an unexpected or light-hearted view: a surprise, a small problem, something funny, then what you learned",
        "be practical and descriptive: how it works in your daily routine, step by step, with concrete details",
        "talk about the people in it: someone close to you, how they see it, and how they changed your view",
    ],
    "opinion": [
        "agree clearly, give two causes and one real-world example from your country or city",
        "argue that it depends: weigh one side against the other, then say where you stand and why",
        "disagree with the usual view, explain what people overlook, and back it up with an example",
        "look ahead: predict how it will change in the next ten or twenty years and what that will mean",
        "focus on solutions: what individuals, schools or governments could do, and which would work best",
    ],
}
TOOLKITS = [
    "phrasal verbs and everyday collocations (e.g. 'catch up with', 'make the most of', 'a tight budget')",
    "idioms and vivid descriptive language: strong adjectives, the senses, feelings",
    "precise topic words for this subject and the collocations they go with",
    "ways of giving and softening opinions, linking ideas and adding examples (e.g. 'to be fair', 'what's more')",
    "comparing and contrasting, and talking about change over time (e.g. 'far more … than', 'these days', 'used to')",
]


# Where each set stands: the first answers freely; the next ones take another side or a balanced view, so a learner
# hears more than one answer to the same question.
STANCES = [
    "",
    "Take a different position from the earlier answers: the other option, the opposite opinion, or a completely "
    "different reason.",
    "Give a balanced answer this time ('it depends', or a bit of both), with reasons none of the earlier answers gave.",
]


def _plan(question: str, part: int, number: int) -> tuple[str, str]:
    """The angle and the kind of language for a question's set `number`: different for each set, mixed per question."""
    pick = random.Random(question)  # noqa: S311 - variety, not security; the same for every set of this question
    angles = list(ANGLES["opinion" if part == 3 else "personal"])
    toolkits = list(TOOLKITS)
    pick.shuffle(angles)
    pick.shuffle(toolkits)
    return angles[number % len(angles)], toolkits[number % len(toolkits)]


def _openings(answers: Sequence[str]) -> list[str]:
    """How earlier answers began (their first few words), for the next set to start differently."""
    return [" ".join(a.split()[:5]) for a in answers if a.strip()]


_LABEL = re.compile(r"^\s*\**\s*([A-Z][A-Z ]{2,20}?)\s*\**\s*:\s*(.*)$")
_LABELS = {"QUESTION", "PROMPTS", "POSITION", "NATURAL", "NATURAL NOTE", "ACADEMIC", "ACADEMIC NOTE"}
_BULLET = re.compile(r"^\s*(?:[-*•]|\d+[.)])\s*(.+)$")


def _sections(answer: str) -> dict[str, str]:
    """The answer's labelled parts ("QUESTION: …", "PROMPTS:" with lines under it), by upper-case label."""
    out: dict[str, list[str]] = {}
    current: str | None = None
    for line in answer.splitlines():
        found = _LABEL.match(line)
        if found and found.group(1).strip() in _LABELS:
            current = found.group(1).strip()
            # "**PROMPTS:**": the bold's closing stars aren't text.
            rest = found.group(2).strip().lstrip("*").strip()
            out[current] = [rest] if rest else []
        elif current is not None:
            out[current].append(line)
    return {k: "\n".join(v).strip() for k, v in out.items()}


def _clean(text: str) -> str:
    return " ".join(text.replace("**", "").split()).strip().strip('"').strip()


def parse_question(answer: str, part: int) -> Question | None:
    """A question (and a part 2 card's prompts) from the model's answer, or None when it isn't usable."""
    found = _sections(answer)
    text = _clean(found.get("QUESTION", "").split("\n")[0])
    if not text or len(text) > 300 or refers_to_exam(text):
        return None
    prompts: list[str] = []
    if part == 2:
        for line in found.get("PROMPTS", "").splitlines():
            bullet = _BULLET.match(line)
            item = _clean(bullet.group(1) if bullet else line)
            if item and len(item) <= 150 and not refers_to_exam(item):
                prompts.append(item)
        prompts = prompts[:5]
        if len(prompts) < 2:
            return None
    return Question(text, prompts)


def _note(text: str) -> str:
    """A sample's note (its useful expressions in quotes), with its quotes kept and balanced."""
    note = " ".join(text.replace("**", "").split()).strip()[:300]
    # The model's list ("a", "b", "c") often loses its first and last quote when the line is read.
    if '", "' in note:
        note = '"' + note.rstrip(".").strip('"') + '"'
    return note


def parse_samples(answer: str) -> tuple[Sample, Sample] | None:
    found = _sections(answer)
    natural, academic = _clean(found.get("NATURAL", "")), _clean(found.get("ACADEMIC", ""))
    if not natural or not academic or refers_to_exam(natural) or refers_to_exam(academic):
        return None
    position = _clean(found.get("POSITION", ""))[:300]
    return (
        Sample(natural, _note(found.get("NATURAL NOTE", "")), position),
        Sample(academic, _note(found.get("ACADEMIC NOTE", "")), position),
    )


def _same(question: str) -> str:
    """How the API compares questions: lower case, single spaces, no end punctuation."""
    return re.sub(r"[\s?.!]+$", "", " ".join(question.split()).lower())


class SpeakingWriter:
    """Asks the local language model (Qwen3-14B) for speaking questions and sample answers."""

    def __init__(self, model: LanguageModel, pick: random.Random | None = None) -> None:
        self._model = model
        self._pick = pick or random.Random()  # noqa: S311 - variety, not security

    def _ask(self, system: str, prompt: str, tokens: int, temperature: float) -> str:
        try:
            return self._model.text(system, prompt, max_tokens=tokens, temperature=temperature)
        except LanguageModelError as error:
            raise SpeakingError(str(error)) from None

    def question(self, level: str, part: int, topic: str | None, avoid: Sequence[str]) -> Question:
        subject = topic or self._pick.choice(TOPICS)
        recent = "\n".join(f"- {q}" for q in list(avoid)[-30:])
        form = "QUESTION: <the question>" + (
            "\nPROMPTS:\n- <what to talk about>\n- <what to talk about>\n- <what to talk about>\n- and explain <…>"
            if part == 2
            else ""
        )
        prompt = (
            f"Write {PARTS[part]}.\nLevel: {level} ({LEVELS.get(level, LEVELS['B1'])}).\nTopic: {subject}.\n"
            + (f"Don't repeat or reword any of these:\n{recent}\n" if recent else "")
            + f"Answer in exactly this form, and nothing else:\n{form}"
        )
        # A reply that can't be read (or names an exam) is asked for again, a few times.
        for _ in range(3):
            made = parse_question(self._ask(QUESTION_SYSTEM, prompt, 220, 0.9), part)
            if made:
                return made
        raise SpeakingError("no usable question")

    def samples(
        self,
        question: str,
        prompts: Sequence[str],
        level: str,
        part: int,
        earlier: Sequence[str] = (),
        positions: Sequence[str] = (),
        number: int | None = None,
    ) -> tuple[Sample, Sample]:
        """
        Set `number` (0-based; by default the one after the `earlier` answers, two per set) of a question's sample
        answers: a natural and an academic answer, different from the `earlier` ones.
        """
        low, high = SAMPLE_WORDS.get(part, SAMPLE_WORDS[1]).get(level, (40, 80))
        card = "".join(f"\n- {p}" for p in prompts)
        # Each set is another way of answering, with its own angle and its own kind of language; the earlier sets
        # are shown so this one shares no ideas, examples, openings or stock phrases with them.
        number = len(earlier) // 2 if number is None else number
        angle, toolkit = _plan(question, part, number)
        others = (
            "\nOther sample answers to this question were already written:\n"
            + "\n".join(f"- {e[:500]}" for e in earlier)
            + "\nYours must be completely different from them: other ideas, other examples and details, other "
            "situations and people, and other words. Don't repeat their main ideas (not even in passing), and "
            "don't reuse their distinctive words or phrases; find fresh ones. Don't begin like any of them ("
            + "; ".join(f'"{o}…"' for o in _openings(earlier))
            + ").\n"
            if earlier
            else ""
        )
        stance = STANCES[min(number, len(STANCES) - 1)]
        taken = [p for p in positions if p]
        stand = (
            "What the earlier answers argued, and their ideas (all of them are taken):\n"
            + "\n".join(f"- {p}" for p in taken)
            + "\n"
            if taken
            else ""
        )
        prompt = (
            f"Question ({level} level): {question}{card}\n{others}{stand}\n"
            + (f"IMPORTANT: {stance}\n" if stance else "")
            + f"Approach for these answers: {angle}.\n"
            f"Language to show off, so learners pick up new expressions: {toolkit}. Use at least five different "
            f"expressions of this kind, natural for {level} level, in each answer.\n"
            "Avoid tired openings like 'Well, …', 'I would like to talk about…' or 'That's a great question'.\n"
            f"Write two spoken answers to it, each {low} to {high} words, telling the same story or making the same "
            "point in two registers:\n"
            "1. NATURAL: relaxed, everyday spoken English, with contractions and a friendly tone.\n"
            "2. ACADEMIC: polished, formal spoken English, with precise vocabulary, linking words and no slang.\n"
            "After each, one short note naming three or four useful expressions from it, in quotes.\n"
            "Answer in exactly this form, and nothing else:\n"
            "POSITION: <one line: what your answers argue or choose, and their main ideas>\n"
            "NATURAL: <the natural answer>\nNATURAL NOTE: <the useful expressions>\n"
            "ACADEMIC: <the academic answer>\nACADEMIC NOTE: <the useful expressions>"
        )
        for _ in range(3):
            made = parse_samples(self._ask(SAMPLES_SYSTEM, prompt, 400 + high * 4, 0.9 if earlier else 0.8))
            if made:
                return made
        raise SpeakingError("no usable sample answers")

    def translate(self, text: str, locale: str) -> str:
        """One sample answer in vi, fr or de."""
        language = LANGUAGES[locale]
        prompt = (
            f"Translate this spoken English answer into {language}.\n\n{text}\n\n"
            f"Answer with the {language} translation only, nothing else."
        )
        for _ in range(2):
            made = _translation(self._ask(TRANSLATE_SYSTEM, prompt, min(4000, 200 + len(text)), 0.2))
            if made and made != " ".join(text.split()):
                return made
        raise SpeakingError("no usable translation")


def _translation(answer: str) -> str:
    """The translation alone: a label ("Translation:") or quotes the model added are taken off."""
    text = answer.strip()
    text = re.sub(r"^\s*\**\s*(translation|bản dịch|traduction|übersetzung)\s*\**\s*:\s*\**\s*", "", text, flags=re.I)
    return " ".join(text.split()).strip().strip('"“”').strip()


class FakeSpeakingWriter:
    """Fixed answers for browser tests: no model is called."""

    def question(self, level: str, part: int, topic: str | None, avoid: Sequence[str]) -> Question:
        n = len(avoid) + 1
        subject = topic or "free time"
        if part == 2:
            return Question(
                f"Describe a place you like to visit for {subject} ({level} {n}).",
                ["where it is", "when you go there", "what you do there", "and explain why you like it"],
            )
        if part == 3:
            return Question(f"Why do people today care about {subject}? ({level} {n})", [])
        return Question(f"What do you usually do in your {subject}? ({level} {n})", [])

    def samples(
        self,
        question: str,
        prompts: Sequence[str],
        level: str,
        part: int,
        earlier: Sequence[str] = (),
        positions: Sequence[str] = (),
        number: int | None = None,
    ) -> tuple[Sample, Sample]:
        n = (len(earlier) // 2 if number is None else number) + 1  # each earlier set gave two answers
        return (
            Sample(f"Well, honestly, I love it. ({level}, sample {n})", "Everyday words and a relaxed tone."),
            Sample(
                f"I would say it is particularly rewarding. ({level}, sample {n})", "Formal words and linking phrases."
            ),
        )

    def translate(self, text: str, locale: str) -> str:
        return f"[{locale.upper()}] {text}"


def make_questions(
    writer: SpeakingWriter | FakeSpeakingWriter,
    level: str,
    part: int,
    count: int,
    topic: str | None,
    avoid: Sequence[str],
    keep_alive: Callable[[int, int], None] = lambda done, total: None,
) -> list[dict[str, object]]:
    """
    Up to `count` new questions, none the same as each other or as one the bank has (`avoid`). Between questions,
    `keep_alive(done, total)` keeps the job claimed and says how far it has got.
    """
    seen = [*avoid]
    taken = {_same(q) for q in avoid}
    made: list[dict[str, object]] = []
    for n in range(count * 2):
        if len(made) == count:
            break
        if n:
            keep_alive(len(made), count)
        q = writer.question(level, part, topic, seen)
        if _same(q.text) in taken:
            continue
        taken.add(_same(q.text))
        seen.append(q.text)
        made.append({"text": q.text, "prompts": q.prompts})
    return made


def make_samples(
    writer: SpeakingWriter | FakeSpeakingWriter,
    question: str,
    prompts: Sequence[str],
    level: str,
    part: int,
    sets: int = 3,
    keep_alive: Callable[[int, int], None] = lambda done, total: None,
) -> dict[str, object]:
    """`sets` different ways of answering, each a natural and an academic answer (ADR 0042, update)."""
    made: list[dict[str, object]] = []
    earlier: list[str] = []
    positions: list[str] = []
    for n in range(sets):
        if n:
            keep_alive(n, sets)
        natural, academic = writer.samples(question, prompts, level, part, earlier, positions)
        earlier += [natural.text, academic.text]
        positions.append(natural.position)
        made.append(
            {
                "natural": {"text": natural.text, "note": natural.note},
                "academic": {"text": academic.text, "note": academic.note},
            }
        )
    return {"sets": made}


def make_one_set(
    writer: SpeakingWriter | FakeSpeakingWriter,
    question: str,
    prompts: Sequence[str],
    level: str,
    part: int,
    number: int,
    others: Sequence[str],
) -> dict[str, object]:
    """Set `number` written again, different from the question's other sets (`others`: their answers)."""
    natural, academic = writer.samples(question, prompts, level, part, others, number=number)
    return {
        "sets": [
            {
                "natural": {"text": natural.text, "note": natural.note},
                "academic": {"text": academic.text, "note": academic.note},
            }
        ]
    }


def make_translations(
    writer: SpeakingWriter | FakeSpeakingWriter,
    items: Sequence[tuple[int, str, str]],
    locales: Sequence[str],
    keep_alive: Callable[[int, int], None] = lambda done, total: None,
) -> list[dict[str, object]]:
    """Each (set, kind, text) answer in each language; an answer that can't be translated is left out."""
    made: list[dict[str, object]] = []
    total = len(locales) * len(items)
    for n, (locale, (set_no, kind, text)) in enumerate((lo, it) for lo in locales for it in items):
        if n:
            keep_alive(n, total)
        try:
            made.append({"locale": locale, "set": set_no, "kind": kind, "text": writer.translate(text, locale)})
        except SpeakingError:
            if not made:
                raise  # nothing at all: the model is down, the job is retried
    return made
