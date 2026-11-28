"""Short Vietnamese translations of dictionary words, drafted by the local language model (shown as machine ones)."""

import logging
from collections.abc import Callable
from typing import Any

from ..vocab.llm import LanguageModel, LanguageModelError

BATCH = 20
POS_NAME = {"noun": "noun", "verb": "verb", "adj": "adjective", "adv": "adverb"}

SYSTEM = (
    "You write a bilingual English-Vietnamese learner's dictionary. For each English word you get its part of speech "
    "and its meaning; answer the usual Vietnamese translation of that meaning, as a Vietnamese dictionary gives it: "
    "one to three short equivalents separated by commas (for example 'làm gián đoạn, phá vỡ'), with no explanation, "
    "no English and no quotation marks."
)


def _schema(count: int) -> dict[str, Any]:
    return {
        "type": "object",
        "properties": {
            "translations": {
                "type": "array",
                "minItems": count,
                "maxItems": count,
                "items": {
                    "type": "object",
                    "properties": {
                        "n": {"type": "integer", "minimum": 1, "maximum": count},
                        "text": {"type": "string"},
                    },
                    "required": ["n", "text"],
                },
            }
        },
        "required": ["translations"],
    }


def fake_word_translations(items: list[dict[str, Any]]) -> dict[str, Any]:
    """For browser tests: each word marked ("[VI] disrupt"), no model. Saved as stand-ins the real AI replaces."""
    return {
        "ai": True,
        "fake": True,
        "items": [{"entryId": i["entryId"], "text": f"[VI] {i['word']}"} for i in items],
    }


def translate_words(
    items: list[dict[str, Any]],
    model: LanguageModel | None,
    log: logging.Logger,
    keep_alive: Callable[[], None] = lambda: None,
) -> dict[str, Any]:
    """Vietnamese for every word the model could translate: [{entryId, text}]. Without the model, none."""
    if model is None:
        return {"ai": False, "items": []}
    out: list[dict[str, Any]] = []
    for at in range(0, len(items), BATCH):
        batch = items[at : at + BATCH]
        numbered = "\n".join(
            f"{n}. {i['word']} ({POS_NAME.get(i['pos'], i['pos'])}): {i.get('definition') or ''}".rstrip(": ")
            for n, i in enumerate(batch, start=1)
        )
        prompt = f"Translate into Vietnamese, one answer per number:\n{numbered}"
        keep_alive()
        try:
            answer = model.json(SYSTEM, prompt, _schema(len(batch)), max_tokens=100 + 40 * len(batch))
        except LanguageModelError as error:
            log.warning("language model unavailable", extra={"reason": str(error)})
            return {"ai": bool(out), "items": out}
        seen: set[int] = set()
        for t in answer.get("translations", []):
            n, text = t.get("n"), t.get("text")
            if not isinstance(n, int) or not isinstance(text, str) or n in seen or not 1 <= n <= len(batch):
                continue
            text = " ".join(text.split()).strip(" .\"'“”")
            if text:
                seen.add(n)
                out.append({"entryId": batch[n - 1]["entryId"], "text": text[:200]})
    return {"ai": True, "items": out}
