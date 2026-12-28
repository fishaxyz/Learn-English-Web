"""Build a sentence (ADR 0047): the learner gets key words split by slashes ("Who / greet / new hires / Monday
morning?") and writes one full, correct sentence with them.

Qwen3-4B writes a set of 5 prompts at a level and on a topic, each with a model answer, in plain labelled lines
(ADR 0039). A prompt is kept only when its model answer uses every prompt word. Checking a learner's sentence is the
Writing check (all mistakes, capitals and punctuation included: this is a full, correct sentence) plus a check that
every prompt word is used, in any form ("greet" counts as greets, greeted, greeting). Nothing is stored.
"""

import re
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any, Protocol

from ..vocab.llm import LanguageModel, LanguageModelError
from .check import _annotator, _lock, check_writing, clean
from .correctors import Corrector

BUILD_LEVELS = ("A1", "A2", "B1", "B2", "C1", "C2")
BUILD_TOPICS = {
    "daily-life": "daily life: home, family, routines and free time",
    "work": "work: the office, colleagues, meetings and new staff",
    "travel": "travel: trips, hotels, transport and directions",
    "food": "food: cooking, restaurants and shopping for food",
    "study": "study: school, university, classes and exams",
    "health": "health: the doctor, sport, sleep and healthy habits",
    "shopping": "shopping: shops, prices, clothes and buying online",
}
SET_SIZE = 5
MAX_PROMPT_CHARS = 200
MAX_SENTENCE_CHARS = 400
MAX_SENTENCE_WORDS = 50

LEVEL_GRAMMAR = {
    "A1": "present simple and 'there is/are', 4 to 7 words in the answer",
    "A2": "present simple and continuous, past simple, 'going to', 6 to 9 words",
    "B1": "past continuous, present perfect, 'will', modals (can, should, must), 'because/when', 8 to 12 words",
    "B2": "present perfect continuous, passives, first and second conditionals, relative clauses, 10 to 14 words",
    "C1": "past perfect, third conditionals, passives with modals, reported speech, participle clauses, 12 to 18 words",
    "C2": "inversion, cleft sentences, mixed conditionals and advanced passives, 14 to 20 words",
}

SYSTEM = (
    "You write English grammar exercises for learners. In each exercise the learner gets key words separated by "
    "slashes and must write one full, correct sentence using them, adding small words and changing verb forms."
)
PROMPT = """Write {count} different exercises about {topic}, for {level} learners.
Grammar and length at this level: {grammar}.

Rules for each exercise:
- PROMPT: 3 to 6 key word groups separated by " / ", in the sentence's own order. ALWAYS include the subject (who or
  what does it: I, she, they, the manager…) or the question word (Who, What, Where…) as the first group. Verbs in the
  base form (greet, not greets/greeted). Leave out only small words the learner can add: articles (a, the),
  prepositions, helping verbs (do, does, is, have, will) and possessives (my, their). End with "?" for a question.
- ANSWER: the one natural, correct sentence, using every key word (verbs in the right form) in the same order. It may
  add only small words: no new nouns, verbs, adjectives or adverbs that aren't in the prompt.
- Mix questions and statements, and use different grammar in different exercises.

{avoid}Example:
PROMPT: Who / greet / new hires / Monday morning?
ANSWER: Who greets the new hires on Monday morning?

Answer in exactly this form, and nothing else:
PROMPT: <key words>
ANSWER: <sentence>"""

_LINE = re.compile(r"^\s*(?:\d+[.)]\s*)?\**\s*(PROMPT|ANSWER)\s*\**\s*:\s*\**\s*(.*?)\s*\**\s*$", re.IGNORECASE)


class BuildPromptError(Exception):
    """The model couldn't write a usable set (or isn't reachable)."""


@dataclass(frozen=True)
class SentencePrompt:
    prompt: str
    answer: str

    def result(self) -> dict[str, str]:
        return {"prompt": self.prompt, "answer": self.answer}


class PromptMaker(Protocol):
    def make(
        self,
        level: str,
        topic: str,
        count: int = SET_SIZE,
        avoid: Sequence[str] = (),
        keep_alive: Callable[[], None] | None = None,
    ) -> list[SentencePrompt]: ...


def parts(prompt: str) -> list[str]:
    """The prompt's word groups, without end punctuation: "Who / greet / new hires?" → ["Who", "greet", "new hires"]."""
    return [p.strip(" ?.!") for p in prompt.split("/") if p.strip(" ?.!")]


def _tokens(text: str) -> list[tuple[str, str]]:
    """A text's words with their dictionary forms, lower-cased (punctuation left out)."""
    with _lock:
        doc: Any = _annotator().parse(text, tokenise=True)
    return [(t.text.lower(), t.lemma_.lower()) for t in doc if not t.is_punct]


def missing_words(prompt: str, sentence: str) -> list[str]:
    """The prompt's word groups the sentence doesn't use: each word of a group must be there, in any form."""
    used = {form for token in _tokens(sentence) for form in token}
    return [
        group for group in parts(prompt) if not all(word in used or lemma in used for word, lemma in _tokens(group))
    ]


# Words an answer may add to its prompt: the "small words" the learner fills in.
SMALL_POS = {"DET", "ADP", "AUX", "PART", "CCONJ", "SCONJ", "PUNCT", "SPACE"}
CONTENT_POS = {"NOUN", "PROPN", "VERB", "ADJ", "ADV", "NUM", "PRON"}


def added_words(prompt: str, answer: str) -> list[str]:
    """The answer's words a learner couldn't guess from the prompt: content words, and the subject (even a pronoun).
    Possessives (their, my) and small words may be added."""
    given = {form for token in _tokens(prompt) for form in token}
    with _lock:
        doc: Any = _annotator().parse(answer, tokenise=True)
    added = []
    for t in doc:
        if t.pos_ in SMALL_POS or t.pos_ not in CONTENT_POS:
            continue
        if t.pos_ == "PRON" and not t.dep_.startswith("nsubj"):
            continue  # "their first day", "need them": the learner adds these
        if t.text.lower() not in given and t.lemma_.lower() not in given:
            added.append(t.text)
    return added


def parse_prompts(text: str, fits: Callable[[SentencePrompt], bool]) -> list[SentencePrompt]:
    """PROMPT/ANSWER pairs from the model's lines, keeping only the ones that fit (and no repeats)."""
    found: list[SentencePrompt] = []
    prompt: str | None = None
    for line in text.splitlines():
        match = _LINE.match(line.replace("**", ""))
        if not match:
            continue
        label, value = match.group(1).upper(), clean(match.group(2))
        if label == "PROMPT":
            prompt = value
        elif prompt is not None:
            # A question's prompt ends with "?", so the learner knows to ask one.
            asked = f"{prompt.rstrip(' .')}?" if value.endswith("?") and not prompt.endswith("?") else prompt
            made = SentencePrompt(asked, value)
            if fits(made) and all(p.prompt.lower() != made.prompt.lower() for p in found):
                found.append(made)
            prompt = None
    return found


def usable(made: SentencePrompt) -> bool:
    """A prompt with 3 to 6 word groups whose answer uses every one of them."""
    groups = parts(made.prompt)
    if not 3 <= len(groups) <= 6 or len(made.prompt) > MAX_PROMPT_CHARS or not made.answer:
        return False
    if len(made.answer) > MAX_SENTENCE_CHARS or not made.answer[0].isupper():
        return False
    if _plain(" ".join(groups)) == _plain(made.answer):
        return False  # the whole answer already, with slashes: nothing to build
    return not missing_words(made.prompt, made.answer) and not added_words(made.prompt, made.answer)


def _plain(text: str) -> str:
    return " ".join(re.findall(r"[a-z0-9']+", text.lower()))


def normalize(prompt: str) -> str:
    """A prompt compared for repeats: lower case, single spaces around slashes, no end punctuation."""
    return " / ".join(" ".join(g.lower().split()) for g in parts(prompt))


class LlmPromptMaker:
    def __init__(self, model: LanguageModel) -> None:
        self._model = model

    def make(
        self,
        level: str,
        topic: str,
        count: int = SET_SIZE,
        avoid: Sequence[str] = (),
        keep_alive: Callable[[], None] | None = None,
    ) -> list[SentencePrompt]:
        """Up to `count` usable prompts, none of them in `avoid` (the model is shown the latest 30 of those)."""
        seen = {normalize(a) for a in avoid}
        shown = "".join(f"- {a}\n" for a in list(avoid)[-30:])
        avoid_text = f"Don't repeat these existing exercises:\n{shown}\n" if shown else ""
        made: list[SentencePrompt] = []
        # Unusable prompts and repeats are dropped; more tries fill the set (a few more for a big bank batch).
        for _ in range(2 + count // SET_SIZE):
            ask = min(count - len(made), SET_SIZE) + 3
            prompt = PROMPT.format(
                count=ask, topic=BUILD_TOPICS[topic], level=level, grammar=LEVEL_GRAMMAR[level], avoid=avoid_text
            )
            try:
                text = self._model.text(SYSTEM, prompt, max_tokens=900, temperature=0.8)
            except LanguageModelError as error:
                raise BuildPromptError(str(error)) from None
            for p in parse_prompts(text, usable):
                key = normalize(p.prompt)
                if key not in seen:
                    seen.add(key)
                    made.append(p)
            if keep_alive is not None:
                keep_alive()
            if len(made) >= count:
                break
        if len(made) < min(3, count):
            raise BuildPromptError(f"only {len(made)} usable prompts")
        return made[:count]


FAKE_PROMPTS = [
    SentencePrompt("Who / greet / new hires / Monday morning?", "Who greets the new hires on Monday morning?"),
    SentencePrompt(
        "What / equipment / new staff / receive / first day?",
        "What equipment does new staff receive on their first day?",
    ),
    SentencePrompt("I / go / work / bus / every day", "I go to work by bus every day."),
    SentencePrompt("She / buy / a new laptop / last week", "She bought a new laptop last week."),
    SentencePrompt("They / have / meeting / ten o'clock", "They have a meeting at ten o'clock."),
]  # fmt: skip


class FakePromptMaker:
    """A fixed set for tests."""

    def make(
        self,
        level: str,
        topic: str,
        count: int = SET_SIZE,
        avoid: Sequence[str] = (),
        keep_alive: Callable[[], None] | None = None,
    ) -> list[SentencePrompt]:
        seen = {normalize(a) for a in avoid}
        made = [p for p in FAKE_PROMPTS if normalize(p.prompt) not in seen][:count]
        # Then numbered ones, new each time, so a bank that already has the fixed ones still gets drafts.
        n = 2
        while len(made) < count:
            extra = SentencePrompt(f"Tom / buy / {n} apples / the market", f"Tom buys {n} apples at the market.")
            if normalize(extra.prompt) not in seen:
                seen.add(normalize(extra.prompt))
                made.append(extra)
            n += 1
        return made


def new_prompts(maker: PromptMaker, level: str, topic: str) -> dict[str, object]:
    if level not in BUILD_LEVELS or topic not in BUILD_TOPICS:
        raise ValueError("level or topic")
    return {"prompts": [p.result() for p in maker.make(level, topic)]}


def check_built(prompt: str, sentence: str, corrector: Corrector) -> dict[str, object]:
    """The learner's sentence: its mistakes (on their own words), the prompt words it leaves out, and whether it's
    right (no mistakes, every word used). Raises ValueError for an empty or too long prompt or sentence."""
    asked = clean(prompt)
    said = clean(sentence)
    if not asked or len(asked) > MAX_PROMPT_CHARS or len(parts(asked)) < 2:
        raise ValueError("prompt")
    if not said or len(said) > MAX_SENTENCE_CHARS or len(said.split(" ")) > MAX_SENTENCE_WORDS:
        raise ValueError("sentence")
    correction = check_writing(said, corrector)
    # Only the learner's own words count ("Who greet…" uses "greet", though its form is a mistake to fix).
    missing = missing_words(asked, said)
    return {"isCorrect": bool(correction["isCorrect"]) and not missing, "missing": missing, "correction": correction}
