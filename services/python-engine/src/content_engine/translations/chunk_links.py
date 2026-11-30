"""
Chunk links (ADR 0022): for each Analysis Mode chunk of a sentence ("For most of the Earth's history"), the piece of
the sentence's translation that means it ("Trong phần lớn lịch sử Trái Đất"), so hovering one lights up the other.

The English chunks are fixed (an editor approved them in Analysis Mode), so the local language model only has to
pick, for each numbered chunk, the words of the translation that mean it, copied exactly. A piece is kept only if it
is really in the translation, as whole words, not overlapping another chunk's piece. Offsets are code points
(Python's string indices) into the translation.
"""

import logging
import re
from collections.abc import Callable
from typing import Any

from ..vocab.llm import LanguageModel, LanguageModelError
from .translate import LANGUAGE

BATCH = 4

SYSTEM = (
    "You help English learners read bilingual texts. You get an English sentence, its translation, and the English "
    "sentence's chunks, numbered. For each chunk, copy the words of the translation that mean that chunk, exactly as "
    "they are written in the translation (same spelling, accents and case), one continuous piece. Use each word of "
    "the translation for one chunk at most. If no continuous piece of the translation means the chunk, answer an "
    "empty string for it."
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
                                    "piece": {"type": "string"},
                                },
                                "required": ["k", "piece"],
                            },
                        },
                    },
                    "required": ["n", "chunks"],
                },
            }
        },
        "required": ["sentences"],
    }


def find(text: str, piece: str, taken: list[tuple[int, int]]) -> tuple[int, int] | None:
    """Where `piece` is in `text` as whole words (any case), the first place not overlapping `taken`."""
    piece = " ".join(piece.split()).strip(" ,.;:!?\"'()\u2018\u2019\u201c\u201d")
    if not piece or not re.search(r"\w", piece):
        return None
    pattern = r"(?<!\w)" + r"\s+".join(re.escape(w) for w in piece.split(" ")) + r"(?!\w)"
    for m in re.finditer(pattern, text, flags=re.IGNORECASE):
        if all(m.end() <= a or m.start() >= b for a, b in taken):
            return m.start(), m.end()
    return None


def link(text: str, chunks: list[dict[str, Any]], pieces: dict[int, str]) -> list[dict[str, int]]:
    """Each chunk with a piece really in the translation: {start, end} (the chunk) and its place in the translation."""
    taken: list[tuple[int, int]] = []
    out: list[dict[str, int]] = []
    for k, chunk in enumerate(chunks, start=1):
        place = find(text, pieces.get(k, ""), taken)
        if place is None:
            continue
        taken.append(place)
        out.append({"start": chunk["start"], "end": chunk["end"], "targetStart": place[0], "targetEnd": place[1]})
    return out


def fake_chunk_links(items: list[dict[str, Any]]) -> dict[str, Any]:
    """For browser tests (the stand-in translations repeat the English): each chunk linked to itself, no model."""
    return {
        "ai": True,
        "items": [
            {
                "id": i["id"],
                "links": link(i["text"], i["chunks"], {k + 1: c["source"] for k, c in enumerate(i["chunks"])}),
            }
            for i in items
        ],
    }


def _describe(n: int, item: dict[str, Any], language: str) -> str:
    chunks = "\n".join(f"   {k}. {c['source']}" for k, c in enumerate(item["chunks"], start=1))
    return f"{n}. English: {item['source']}\n   {language}: {item['text']}\n   Chunks:\n{chunks}"


def link_chunks(
    items: list[dict[str, Any]],
    locale: str,
    model: LanguageModel | None,
    log: logging.Logger,
    keep_alive: Callable[[], None] = lambda: None,
) -> dict[str, Any]:
    """Links for every translation it could do: [{id, links}]. Without the model, none."""
    language = LANGUAGE.get(locale)
    if model is None or language is None:
        return {"ai": False, "items": []}
    out: list[dict[str, Any]] = []
    for i in range(0, len(items), BATCH):
        batch = [item for item in items[i : i + BATCH] if item["chunks"]]
        if not batch:
            continue
        prompt = (
            f"For each sentence, copy the piece of the {language} translation that means each English chunk.\n\n"
            + "\n\n".join(_describe(n + 1, item, language) for n, item in enumerate(batch))
            + "\n\nFor each sentence number, answer one piece per chunk number."
        )
        keep_alive()
        sizes = [len(item["chunks"]) for item in batch]
        try:
            answer = model.json(SYSTEM, prompt, _schema(sizes), max_tokens=200 + 50 * sum(sizes))
        except LanguageModelError as error:
            log.warning("language model unavailable", extra={"reason": str(error)})
            return {"ai": bool(out), "items": out}
        seen: set[int] = set()
        for answered in answer.get("sentences", []):
            n = answered.get("n")
            if not isinstance(n, int) or n in seen or not 1 <= n <= len(batch):
                continue
            seen.add(n)
            pieces: dict[int, str] = {}
            for c in answered.get("chunks", []):
                k, piece = c.get("k"), c.get("piece")
                if isinstance(k, int) and isinstance(piece, str):
                    pieces.setdefault(k, piece)
            item = batch[n - 1]
            out.append({"id": item["id"], "links": link(item["text"], item["chunks"], pieces)})
    return {"ai": True, "items": out}
