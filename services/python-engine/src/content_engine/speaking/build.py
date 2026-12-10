"""Build your own answer (ADR 0042, update): a learner writes their ideas for a speaking question, one per line, and
Qwen3-4B turns them into one finished spoken answer at the question's level, keeping their ideas, with the fixes it
made to their words and one tip. Answered in plain labelled lines (ADR 0039), read here. Nothing is stored.
"""

import re
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Protocol

from ..vocab.llm import LanguageModel, LanguageModelError
from .bank import SAMPLE_WORDS

MAX_IDEAS = 12
MAX_IDEA_CHARS = 300
MAX_FIXES = 6

LEVEL_STYLE = {
    "A2": "very simple, everyday words and short sentences",
    "B1": "everyday words, simple linking words (and, but, because, so) and a few useful phrases",
    "B2": "a good range of everyday and topic words, some idioms and a variety of sentence structures",
    "C1": "precise, natural vocabulary, idioms and complex sentences, used with ease",
}

SYSTEM = (
    "You are a friendly English speaking teacher. You help a learner turn their own ideas into a good spoken answer "
    "they could say out loud. You keep their ideas, facts and opinions, and only improve the English."
)
PROMPT = """Speaking question (part {part}, {level} level): {question}{card}

The learner's ideas, one per line. They may have mistakes:
{ideas}

Turn these ideas into ONE complete spoken answer the learner could say, {low} to {high} words,
at {level} level: {style}.
- Keep the learner's own ideas, facts, opinions and order. Don't invent new facts; you may add small linking details.
- Fix grammar, spelling and word choice, and join the ideas with natural linking words.
- Natural spoken English with contractions, in the first person, as the learner speaking. No headings or lists.
Then list up to {fixes} corrections of the learner's own words, each as: "their words" → "better words": why (short).
Then one short tip for answering this kind of question better next time.

Answer in exactly this form, and nothing else:
ANSWER: <the finished answer>
FIXES:
- "<their words>" → "<better words>": <why>
TIP: <one sentence>"""

_LABEL = re.compile(r"^\s*\**\s*(ANSWER|FIXES|TIP)\s*\**\s*:\s*\**\s*(.*)$")
_FIX = re.compile(r"""^\s*(?:[-*•]|\d+[.)])?\s*["“']?(.+?)["”']?\s*(?:→|->|=>)\s*["“']?(.+?)["”']?\s*(?::\s*(.*))?$""")


class BuildError(Exception):
    """The model couldn't give a usable answer (or isn't reachable)."""


@dataclass(frozen=True)
class Fix:
    before: str
    after: str
    why: str


@dataclass(frozen=True)
class Built:
    answer: str
    fixes: list[Fix]
    tip: str

    def result(self) -> dict[str, object]:
        return {
            "answer": self.answer,
            "fixes": [{"from": f.before, "to": f.after, "why": f.why} for f in self.fixes],
            "tip": self.tip,
        }


def _clean(text: str) -> str:
    return " ".join(text.replace("**", "").split()).strip()


def parse_built(answer: str) -> Built | None:
    """The model's labelled answer, or None when there's no usable ANSWER."""
    parts: dict[str, list[str]] = {}
    current: str | None = None
    for line in answer.splitlines():
        found = _LABEL.match(line)
        if found:
            current = found.group(1)
            parts[current] = [found.group(2)] if found.group(2).strip() else []
        elif current is not None:
            parts[current].append(line)
    text = _clean(" ".join(parts.get("ANSWER", []))).strip('"“”')
    if len(text.split()) < 5:
        return None
    fixes: list[Fix] = []
    for line in parts.get("FIXES", []):
        found = _FIX.match(line.replace("**", ""))
        if not found:
            continue
        before, after = _clean(found.group(1)), _clean(found.group(2))
        if before and after and before.lower() != after.lower():
            fixes.append(Fix(before[:200], after[:200], _clean(found.group(3) or "")[:200]))
    return Built(text, fixes[:MAX_FIXES], _clean(" ".join(parts.get("TIP", [])))[:300])


def clean_ideas(ideas: Sequence[str]) -> list[str]:
    """The learner's lines: bullets taken off, empty lines dropped, capped. Raises ValueError when there are none."""
    out = []
    for idea in ideas:
        line = re.sub(r"^\s*(?:[-*•]|\d+[.)])\s*", "", str(idea)).strip()
        if line:
            if len(line) > MAX_IDEA_CHARS:
                raise ValueError("idea too long")
            out.append(" ".join(line.split()))
    if not out or len(out) > MAX_IDEAS:
        raise ValueError("ideas")
    return out


class AnswerBuilder(Protocol):
    def build(self, question: str, prompts: Sequence[str], level: str, part: int, ideas: Sequence[str]) -> Built: ...


class LlmAnswerBuilder:
    """Qwen3-4B (the correcting model's server), asked in plain labelled lines."""

    def __init__(self, model: LanguageModel) -> None:
        self._model = model

    def build(self, question: str, prompts: Sequence[str], level: str, part: int, ideas: Sequence[str]) -> Built:
        low, high = SAMPLE_WORDS.get(part, SAMPLE_WORDS[1]).get(level, (40, 80))
        prompt = PROMPT.format(
            part=part,
            level=level,
            question=question,
            card="".join(f"\n- {p}" for p in prompts),
            ideas="\n".join(f"- {i}" for i in ideas),
            low=low,
            high=high,
            style=LEVEL_STYLE.get(level, LEVEL_STYLE["B1"]),
            fixes=MAX_FIXES,
        )
        for _ in range(2):
            try:
                reply = self._model.text(SYSTEM, prompt, max_tokens=400 + high * 3, temperature=0.4)
            except LanguageModelError as error:
                raise BuildError(str(error)) from None
            made = parse_built(reply)
            if made:
                return made
        raise BuildError("no usable answer")


class FakeAnswerBuilder:
    """A fixed answer for browser tests: no model is called."""

    def build(self, question: str, prompts: Sequence[str], level: str, part: int, ideas: Sequence[str]) -> Built:
        joined = " ".join(i.rstrip(".") + "." for i in ideas)
        return Built(
            f"Well, {joined} ({level}, part {part})",
            [Fix(ideas[0], ideas[0].rstrip(".") + ".", "A full stop ends the sentence.")],
            "Give a reason or an example for each idea.",
        )
