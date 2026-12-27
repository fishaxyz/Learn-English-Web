"""Chatting (ADR 0046): a learner chats with an AI friend at the level and on the topic they picked.

Each learner message is answered twice, at the same time: the friend replies to what the learner meant (Qwen3-4B,
plain text), and the Writing check corrects it (check.py: the model fixes, ERRANT places each fix on the learner's
own words). Only real errors are kept: grammar, wrong words and spelling. Casual chat style (capitals, punctuation,
contractions) is left alone. Nothing is stored and messages are never logged.
"""

import re
from collections.abc import Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import Literal, Protocol

from ..vocab.llm import LanguageModel, LanguageModelError
from .check import check_writing, clean
from .correctors import Corrector, CorrectorError

CHAT_LEVELS = ("A1", "A2", "B1", "B2", "C1", "C2")
TOPICS = {
    "anything": "anything the learner wants to talk about",
    "daily-life": "daily life: routines, family, home and the weekend",
    "travel": "travel: trips, places, holidays and getting around",
    "food": "food: cooking, eating out and favourite dishes",
    "work-study": "work and study: jobs, school, plans and goals",
    "hobbies": "hobbies: sports, games and free time",
    "films-music": "films, series, books and music",
}
MAX_MESSAGE_WORDS = 60
MAX_MESSAGE_CHARS = 500
MAX_HISTORY = 10
MAX_REPLY_CHARS = 600

LEVEL_STYLE = {
    "A1": "very short, very simple sentences and the most common everyday words; present tense mostly",
    "A2": "short, simple sentences and everyday words",
    "B1": "everyday words and simple linking words (and, but, because, so)",
    "B2": "natural everyday English with some common idioms and phrasal verbs",
    "C1": "natural, fluent English with idioms and a varied vocabulary",
    "C2": "fully natural, fluent English, as with a native-speaker friend",
}

SYSTEM = (
    "You are Sam, a friendly English-speaking friend chatting by text with someone who is learning English. "
    "You are curious, warm and casual. You never correct their English and never mention mistakes: you answer "
    "what they meant. You never say you are an AI unless they ask."
)
PROMPT = """Topic: {topic}.
Write at {level} level: {style}.

The chat so far:
{history}

Write Sam's next message only: 1 to 3 short sentences, like a text message. React to what they said, share a little
about yourself sometimes, and usually end with one easy question that keeps the chat going. No emojis lists, no
headings, no quotes around the message."""
OPENING = """Topic: {topic}.
Write at {level} level: {style}.

Start the chat: greet them in one short sentence and ask one easy, friendly question about the topic. 1 to 2
sentences, like a text message."""

# What a chat message may leave out without being wrong: capitals, punctuation and spacing, contractions.
CASUAL_LABELS = {"Capital letters and spacing", "Punctuation", "Contraction"}


class ChatError(Exception):
    """The friend couldn't answer (the model is down or answered nothing usable)."""


@dataclass(frozen=True)
class Message:
    role: Literal["learner", "friend"]
    text: str


class ChatFriend(Protocol):
    def reply(self, level: str, topic: str, history: Sequence[Message]) -> str: ...


def _transcript(history: Sequence[Message]) -> str:
    return "\n".join(f"{'Learner' if m.role == 'learner' else 'Sam'}: {m.text}" for m in history)


def tidy_reply(text: str) -> str:
    """The model's message as one tidy line: no speaker label, quotes or markdown."""
    line = " ".join(text.replace("**", "").split()).strip()
    line = re.sub(r"^(?:Sam|Friend)\s*:\s*", "", line, flags=re.IGNORECASE)
    if len(line) >= 2 and line[0] in "\"“'" and line[-1] in "\"”'":
        line = line[1:-1].strip()
    if len(line) > MAX_REPLY_CHARS:
        cut = line[:MAX_REPLY_CHARS]
        end = max(cut.rfind(". "), cut.rfind("? "), cut.rfind("! "))
        line = cut[: end + 1] if end > 0 else cut
    return line


class LlmChatFriend:
    def __init__(self, model: LanguageModel) -> None:
        self._model = model

    def reply(self, level: str, topic: str, history: Sequence[Message]) -> str:
        args = {"topic": TOPICS[topic], "level": level, "style": LEVEL_STYLE[level]}
        prompt = PROMPT.format(history=_transcript(history), **args) if history else OPENING.format(**args)
        try:
            text = tidy_reply(self._model.text(SYSTEM, prompt, max_tokens=160, temperature=0.7))
        except LanguageModelError as error:
            raise ChatError(str(error)) from None
        if not text:
            raise ChatError("empty")
        return text


class FakeChatFriend:
    """Fixed replies for tests."""

    def reply(self, level: str, topic: str, history: Sequence[Message]) -> str:
        if not history:
            return f"Hi! I'm Sam. Let's chat about {topic.replace('-', ' ')}. How are you today?"
        return f"That's interesting! Tell me more. ({len(history)} messages, {level})"


def valid_message(text: str) -> str:
    message = clean(text)
    if not message:
        raise ValueError("empty")
    if len(message) > MAX_MESSAGE_CHARS or len(message.split(" ")) > MAX_MESSAGE_WORDS:
        raise ValueError("too long")
    return message


def valid_history(items: object) -> list[Message]:
    if not isinstance(items, list) or len(items) > MAX_HISTORY:
        raise ValueError("history")
    history: list[Message] = []
    for item in items:
        if not isinstance(item, dict):
            raise ValueError("history")
        role, text = item.get("role"), item.get("text")
        if role not in ("learner", "friend") or not isinstance(text, str):
            raise ValueError("history")
        tidy = clean(text)[:MAX_REPLY_CHARS]
        if tidy:
            history.append(Message(role, tidy))
    return history


def casual_correction(result: dict[str, object]) -> dict[str, object] | None:
    """The Writing check's result for a chat message, keeping real errors only; None when there are none."""
    issues = [
        i
        for i in result["issues"]  # type: ignore[attr-defined]
        if isinstance(i, dict) and i.get("label") not in CASUAL_LABELS and i.get("category") != "PUNCTUATION"
    ]
    if not issues:
        return None
    original = str(result["original"])
    # fixStart/fixEnd point into the Writing check's corrected text, which also has the casual fixes: not used here.
    kept = [{**i, "fixStart": None, "fixEnd": None} for i in issues]
    return {"original": original, "corrected": apply_fixes(original, kept), "issues": kept}


def apply_fixes(original: str, issues: Sequence[dict[str, object]]) -> str:
    """The learner's message with only the kept fixes made (so casual style stays as they wrote it)."""
    out, at = [], 0
    for i in sorted(issues, key=lambda i: int(str(i["start"]))):
        start, end, fix = int(str(i["start"])), int(str(i["end"])), str(i["suggestion"])
        if start < at or (not fix and start == end):
            continue
        if not fix and i.get("label") == "Check the spelling":
            continue  # a word to check, with no fix to make
        out.append(original[at:start])
        if start == end:  # a word added before the next word (or at the very end)
            fix = f"{fix} " if start < len(original) else f" {fix}"
        out.append(fix)
        at = end
    out.append(original[at:])
    return re.sub(r" {2,}", " ", "".join(out)).strip()


def chat_turn(
    friend: ChatFriend, corrector: Corrector | None, level: str, topic: str, history: list[Message], message: str | None
) -> dict[str, object]:
    """The friend's reply (and the correction of the learner's message, when there's one and it has errors)."""
    if level not in CHAT_LEVELS or topic not in TOPICS:
        raise ValueError("level or topic")
    if message is None:
        return {"reply": friend.reply(level, topic, history[-MAX_HISTORY:]), "correction": None}
    said = valid_message(message)
    talk = [*history, Message("learner", said)][-MAX_HISTORY:]
    with ThreadPoolExecutor(max_workers=2) as pool:
        replying = pool.submit(friend.reply, level, topic, talk)
        checking = pool.submit(check_writing, said, corrector) if corrector is not None else None
        reply = replying.result()
        try:
            correction = casual_correction(checking.result()) if checking is not None else None
        except (CorrectorError, ValueError):  # a failed correction never stops the chat
            correction = None
    return {"reply": reply, "correction": correction}
