"""
Suggests a lesson's lexical vocabulary with the local language model (ADR 0031).

The editor's vocabulary sheet comes first; this finds more: keywords, collocations, idioms and phrasal verbs from
the script that are worth learning at the lesson's level and aren't in the lesson yet. Each comes with a short
English definition, a meaning in the learner's language, how it's used and the sentence it's in. The API keeps only
items it finds in the script; an owner or admin approves each one before learners see it.
"""

import logging
import re
from collections.abc import Callable, Sequence
from typing import Any

from ..vocab.llm import LanguageModel, LanguageModelError

KINDS = ["KEYWORD", "COLLOCATION", "IDIOM", "PHRASAL_VERB"]
LANGUAGE_NAMES = {"vi": "Vietnamese", "fr": "French", "de": "German"}
MAX_ITEMS = 12

S = {"type": "string"}
SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "maxItems": MAX_ITEMS,
            "items": {
                "type": "object",
                "properties": {
                    "text": S,
                    "kind": {"enum": KINDS},
                    "part_of_speech": S,
                    "definition": S,
                    "meaning": S,
                    "usage": S,
                    "example": S,
                    "synonyms": {"type": "array", "maxItems": 3, "items": S},
                },
                "required": ["text", "kind", "part_of_speech", "definition", "meaning", "usage", "example", "synonyms"],
            },
        }
    },
    "required": ["items"],
}

SYSTEM = (
    "You choose the vocabulary an English learner should study in a reading passage: useful academic keywords, "
    "strong collocations, idioms and phrasal verbs, written in their base form. You explain each one simply and "
    "accurately. Never choose names, numbers or very common words."
)


def _str(value: object, limit: int) -> str | None:
    return " ".join(value.split())[:limit] or None if isinstance(value, str) else None


def suggestion_prompt(blocks: Sequence[dict[str, str]], level: str | None, language: str, avoid: Sequence[str]) -> str:
    text = "\n\n".join(b["text"] for b in blocks)
    name = LANGUAGE_NAMES.get(language, "Vietnamese")
    prompt = (
        f"Learners' level: CEFR {level or 'B2'}.\n\nPassage:\n{text}\n\n"
        f"Choose up to {MAX_ITEMS} items from this passage that a {level or 'B2'} learner should learn. For each:\n"
        '"text": the item in its base form ("disrupt", "habitat loss", "rely on", "the tip of the iceberg"), using '
        "the passage's own words;\n"
        '"kind": KEYWORD (one word), COLLOCATION, IDIOM or PHRASAL_VERB;\n'
        '"part_of_speech": n, v, adj, adv, phr v or idiom;\n'
        '"definition": a short, simple English definition;\n'
        f'"meaning": its meaning in {name}, a few words;\n'
        '"usage": how it is used, as a pattern ("disrupt + a routine/service");\n'
        '"example": the sentence from the passage that contains it, copied exactly;\n'
        '"synonyms": up to 3 synonyms (may be empty).'
    )
    if avoid:
        prompt += "\nThe lesson already has these; don't choose them again:\n" + "\n".join(
            f"- {a}" for a in list(avoid)[:80]
        )
    return prompt


def build_items(answer: dict[str, Any], avoid: Sequence[str]) -> list[dict[str, Any]]:
    """The model's answer as items for the API; anything incomplete or already in the lesson is left out."""
    seen = {a.strip().lower() for a in avoid}
    out: list[dict[str, Any]] = []
    for it in answer.get("items", []) if isinstance(answer.get("items"), list) else []:
        if not isinstance(it, dict):
            continue
        text = _str(it.get("text"), 80)
        kind = it.get("kind")
        if not text or kind not in KINDS or text.lower() in seen or not re.search(r"[A-Za-z]", text):
            continue
        seen.add(text.lower())
        raw = it.get("synonyms")
        synonyms: list[Any] = raw if isinstance(raw, list) else []
        out.append(
            {
                "text": text,
                "kind": kind,
                "partOfSpeech": _str(it.get("part_of_speech"), 20),
                "definition": _str(it.get("definition"), 400),
                "meaning": _str(it.get("meaning"), 200),
                "usage": _str(it.get("usage"), 200),
                "example": _str(it.get("example"), 400),
                "synonyms": [s for s in (_str(x, 60) for x in synonyms[:3]) if s],
            }
        )
    return out


def suggest_items(
    blocks: Sequence[dict[str, str]],
    level: str | None,
    language: str,
    avoid: Sequence[str],
    model: LanguageModel | None,
    log: logging.Logger,
    keep_alive: Callable[[], None] = lambda: None,
) -> dict[str, Any]:
    """Suggestions for the whole script; without the model there are none."""
    if model is None:
        return {"ai": False, "items": []}
    keep_alive()
    try:
        answer = model.json(SYSTEM, suggestion_prompt(blocks, level, language, avoid), SCHEMA, max_tokens=3000)
    except LanguageModelError as error:
        log.warning("language model unavailable", extra={"reason": str(error)})
        return {"ai": False, "items": []}
    return {"ai": True, "items": build_items(answer, avoid)}


def fake_items(blocks: Sequence[dict[str, str]], language: str, avoid: Sequence[str]) -> dict[str, Any]:
    """Fixed suggestions for the browser tests (TRANSLATION_PROVIDER=fake): the passage's two longest words."""
    seen = {a.strip().lower() for a in avoid}
    words: list[str] = []
    for word in re.findall(r"[A-Za-z]{8,}", " ".join(b["text"] for b in blocks)):
        if word.lower() not in seen and word.lower() not in (w.lower() for w in words):
            words.append(word.lower())
    words.sort(key=len, reverse=True)
    return {
        "ai": False,
        "items": [
            {
                "text": w,
                "kind": "KEYWORD",
                "partOfSpeech": "n",
                "definition": f"A word from the text: {w}.",
                "meaning": f"({language}) {w}",
                "usage": None,
                "example": None,
                "synonyms": [],
            }
            for w in words[:2]
        ],
    }
