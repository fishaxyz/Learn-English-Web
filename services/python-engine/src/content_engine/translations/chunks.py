"""
Chunk-by-chunk translations (ADR 0021): each Analysis Mode chunk of a sentence ("Street lamps" | "make" | "the
night sky" | "brighter") translated on its own, to sit beneath it on the reading page.

The language model sees one whole sentence at a time (and its sentence translation, when there is one, so the words
agree), with its chunks numbered, and answers one numbered line per chunk (ADR 0039): plain lines, which small
models answer reliably, read back by `lines`.
"""

import logging
from collections.abc import Callable
from typing import Any

from ..vocab.llm import LanguageModel, LanguageModelError
from .lines import answer_format, numbered, same_words
from .translate import LANGUAGE

ROLE = {"S": "subject", "V": "verb", "O": "object", "C": "complement", "A": "adverbial"}

SYSTEM = (
    "You translate English sentences chunk by chunk for English learners. Each chunk is a part of the sentence "
    "(its subject, verb, object, complement or adverbial). Translate every chunk on its own, so that its translation "
    "means exactly that chunk, as it is used in this sentence: natural wording, but no words from other chunks. "
    "Learners read each translation beneath its English chunk. When a translation of the whole sentence is given, "
    "reuse its words for each chunk where they fit. Keep names as they are. Never answer with the English chunk."
)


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


def _describe(sentence: dict[str, Any], language: str) -> str:
    lines = [f"English: {sentence['text']}"]
    if sentence.get("translation"):
        lines.append(f"{language} (whole sentence): {sentence['translation']}")
    lines.append("Chunks:")
    for k, chunk in enumerate(sentence["chunks"], start=1):
        lines.append(f"{k}. ({ROLE.get(chunk['role'], 'part')}) {chunk['source']}")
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
    for sentence in sentences:
        chunks = sentence["chunks"]
        if not chunks:
            continue
        prompt = f"Translate each chunk into {language}.\n\n{_describe(sentence, language)}\n\n" + answer_format(
            len(chunks), f"{language} for that chunk"
        )
        keep_alive()
        try:
            answer = model.text(SYSTEM, prompt, max_tokens=100 + 60 * len(chunks))
        except LanguageModelError as error:
            log.warning("language model unavailable", extra={"reason": str(error)})
            return {"ai": bool(items), "items": items}
        texts = numbered(answer, len(chunks))
        # Every chunk needs its translation; a sentence with any missing is left for another try.
        if not all(texts.get(k) for k in range(1, len(chunks) + 1)):
            continue
        ordered = [texts[k] for k in range(1, len(chunks) + 1)]
        # The English handed back (a small model's usual slip): not a translation.
        if all(same_words(t, c["source"]) for t, c in zip(ordered, chunks, strict=True)):
            log.warning("chunks answered in English", extra={"block": sentence["blockId"]})
            continue
        items.append({"blockId": sentence["blockId"], "start": sentence["start"], "texts": ordered})
    return {"ai": True, "items": items}
