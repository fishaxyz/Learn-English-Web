"""
Chunk links (ADR 0022): for each Analysis Mode chunk of a sentence ("For most of the Earth's history"), the piece of
the sentence's translation that means it ("Trong phần lớn lịch sử Trái Đất"), so hovering one lights up the other.

The English chunks are fixed (an editor approved them in Analysis Mode), so the language model only has to pick, for
each numbered chunk, the words of the translation that mean it, copied exactly. It sees one sentence at a time and
answers one numbered line per chunk (ADR 0039), read back by `lines`. A piece is kept only if it is really in the
translation, as whole words, not overlapping another chunk's piece. Offsets are code points (Python's string
indices) into the translation.
"""

import logging
import re
from collections.abc import Callable
from typing import Any

from ..vocab.llm import LanguageModel, LanguageModelError
from .lines import answer_format, numbered
from .translate import LANGUAGE

SYSTEM = (
    "You help English learners read bilingual texts. You get an English sentence, its translation, and the English "
    "sentence's chunks, numbered. For each chunk, copy the words of the translation that mean that chunk, exactly as "
    "they are written in the translation (same spelling, accents and case), one continuous piece. Use each word of "
    "the translation for one chunk at most. If no continuous piece of the translation means the chunk, answer a dash "
    "(-) for it."
)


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


def _describe(item: dict[str, Any], language: str) -> str:
    chunks = "\n".join(f"{k}. {c['source']}" for k, c in enumerate(item["chunks"], start=1))
    return f"English: {item['source']}\n{language}: {item['text']}\nChunks:\n{chunks}"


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
    for item in items:
        chunks = item["chunks"]
        if not chunks:
            continue
        prompt = (
            f"For each chunk, copy the piece of the {language} translation that means it.\n\n"
            f"{_describe(item, language)}\n\n" + answer_format(len(chunks), f"the {language} words for that chunk")
        )
        keep_alive()
        try:
            answer = model.text(SYSTEM, prompt, max_tokens=100 + 50 * len(chunks))
        except LanguageModelError as error:
            log.warning("language model unavailable", extra={"reason": str(error)})
            return {"ai": bool(out), "items": out}
        out.append({"id": item["id"], "links": link(item["text"], chunks, numbered(answer, len(chunks)))})
    return {"ai": True, "items": out}
