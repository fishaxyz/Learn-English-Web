"""
Chunk-by-chunk translations (ADR 0021): each Analysis Mode chunk of a sentence ("Street lamps" | "make" | "the
night sky" | "brighter") translated on its own, to sit beneath it on the reading page.

The local language model sees each whole sentence (and its sentence translation, when there is one, so the words
agree), with its chunks numbered, and answers one translation per chunk. A few sentences go in each request.
"""

import logging
from collections.abc import Callable
from typing import Any

from ..vocab.llm import LanguageModel, LanguageModelError
from .translate import LANGUAGE

BATCH = 4
ROLE = {"S": "subject", "V": "verb", "O": "object", "C": "complement", "A": "adverbial"}

SYSTEM = (
    "You translate English sentences chunk by chunk for English learners. Each chunk is a part of the sentence "
    "(its subject, verb, object, complement or adverbial). Translate every chunk on its own, so that its translation "
    "means exactly that chunk, as it is used in this sentence: natural wording, but no words from other chunks. "
    "Learners read each translation beneath its English chunk. When a translation of the whole sentence is given, "
    "reuse its words for each chunk where they fit. Keep names as they are."
)


def _schema(sizes: list[int]) -> dict[str, Any]:
    return {
        "type": "object",
        "properties": {
            "sentences": {
                "type": "array",
                "maxItems": len(sizes),
                "items": {
                    "type": "object",
                    "properties": {
                        "n": {"type": "integer", "minimum": 1, "maximum": len(sizes)},
                        "chunks": {
                            "type": "array",
                            "maxItems": max(sizes),
                            "items": {
                                "type": "object",
                                "properties": {
                                    "k": {"type": "integer", "minimum": 1, "maximum": max(sizes)},
                                    "text": {"type": "string"},
                                },
                                "required": ["k", "text"],
                            },
                        },
                    },
                    "required": ["n", "chunks"],
                },
            }
        },
        "required": ["sentences"],
    }


def fake_chunks(sentences: list[dict[str, Any]], locale: str) -> dict[str, Any]:
    """For browser tests: each chunk marked with the language ("[VI] the night sky"), no model."""
    items = [
        {
            "blockId": s["blockId"],
            "start": s["start"],
            "texts": [f"[{locale.upper()}] {c['source']}" for c in s["chunks"]],
        }
        for s in sentences
    ]
    return {"ai": True, "items": items}


def _describe(n: int, sentence: dict[str, Any], language: str) -> str:
    lines = [f"{n}. English: {sentence['text']}"]
    if sentence.get("translation"):
        lines.append(f"   {language} (whole sentence): {sentence['translation']}")
    lines.append("   Chunks:")
    for k, chunk in enumerate(sentence["chunks"], start=1):
        lines.append(f"   {k}. ({ROLE.get(chunk['role'], 'part')}) {chunk['source']}")
    return "\n".join(lines)


def translate_chunks(
    sentences: list[dict[str, Any]],
    locale: str,
    model: LanguageModel | None,
    log: logging.Logger,
    keep_alive: Callable[[], None] = lambda: None,
) -> dict[str, Any]:
    """Each sentence it could translate: [{blockId, start, texts}], one text per chunk. Without the model, none."""
    language = LANGUAGE.get(locale)
    if model is None or language is None:
        return {"ai": False, "items": []}
    items: list[dict[str, Any]] = []
    for i in range(0, len(sentences), BATCH):
        batch = [s for s in sentences[i : i + BATCH] if s["chunks"]]
        if not batch:
            continue
        prompt = (
            f"Translate each chunk into {language}.\n\n"
            + "\n\n".join(_describe(n + 1, s, language) for n, s in enumerate(batch))
            + "\n\nFor each sentence number, answer one translation per chunk number."
        )
        keep_alive()
        sizes = [len(s["chunks"]) for s in batch]
        try:
            answer = model.json(SYSTEM, prompt, _schema(sizes), max_tokens=200 + 60 * sum(sizes))
        except LanguageModelError as error:
            log.warning("language model unavailable", extra={"reason": str(error)})
            return {"ai": bool(items), "items": items}
        seen: set[int] = set()
        for answered in answer.get("sentences", []):
            n = answered.get("n")
            if not isinstance(n, int) or n in seen or not 1 <= n <= len(batch):
                continue
            seen.add(n)
            sentence = batch[n - 1]
            texts: dict[int, str] = {}
            for c in answered.get("chunks", []):
                k, text = c.get("k"), c.get("text")
                if isinstance(k, int) and isinstance(text, str) and " ".join(text.split()):
                    texts.setdefault(k, " ".join(text.split()))
            # Every chunk needs its translation; a sentence with any missing is left for another try.
            if all(k in texts for k in range(1, len(sentence["chunks"]) + 1)):
                items.append(
                    {
                        "blockId": sentence["blockId"],
                        "start": sentence["start"],
                        "texts": [texts[k] for k in range(1, len(sentence["chunks"]) + 1)],
                    }
                )
    return {"ai": True, "items": items}
