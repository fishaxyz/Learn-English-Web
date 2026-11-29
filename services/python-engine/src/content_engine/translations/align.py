"""
Links between an English sentence and its translation (ADR 0020): which word or phrase matches which ("rely on" ↔
"phụ thuộc vào"), so hovering one lights up the other on the reading page.

The local language model reads a few sentence pairs at a time and lists matching pieces, each copied exactly from
its sentence. A piece is kept only if it is really there: found as whole words, not overlapping another piece on the
same side. Offsets are code points (Python's string indices), English ones into the sentence, translated ones into
the translation.
"""

import logging
import re
from collections.abc import Callable
from typing import Any

from ..vocab.llm import LanguageModel, LanguageModelError
from .translate import LANGUAGE

BATCH = 6
MAX_PAIRS = 40

SYSTEM = (
    "You align bilingual reading material for English learners. For each English sentence and its translation, "
    "list the pieces that match: words, collocations, phrasal verbs, idioms and short chunks, each English piece "
    "with the piece of the translation that means it. English pieces are short: one to four words. Keep a "
    "collocation, phrasal verb or idiom together ('light pollution', 'rely on', 'carry out', 'the tip of the "
    "iceberg' may be longer), but split clauses into their words and phrases ('attention should not be diverted' "
    "-> 'attention', 'should not', 'be diverted'). Copy every piece exactly as it is written in its sentence (same "
    "spelling, accents and case). Match only what really corresponds; leave out punctuation and pieces with no "
    "match. Pieces on the same side never overlap."
)


# How short the pieces should be: models follow an example better than a rule. (Vietnamese, the language most checked;
# the pieces' size is what it teaches, whatever the language.)
EXAMPLE = (
    "Example (pieces of one to four words; a collocation or phrasal verb stays together):\n"
    "English: Attention should not be diverted away from habitat loss.\n"
    "Translation: Sự chú ý không nên bị chuyển hướng khỏi việc mất môi trường sống.\n"
    "Pieces: Attention = Sự chú ý | should not = không nên | be diverted away from = bị chuyển hướng khỏi | "
    "habitat loss = việc mất môi trường sống"
)


def _schema(count: int) -> dict[str, Any]:
    return {
        "type": "object",
        "properties": {
            "links": {
                "type": "array",
                "maxItems": count,
                "items": {
                    "type": "object",
                    "properties": {
                        "n": {"type": "integer", "minimum": 1, "maximum": count},
                        "pairs": {
                            "type": "array",
                            "maxItems": MAX_PAIRS,
                            "items": {
                                "type": "object",
                                "properties": {"en": {"type": "string"}, "tr": {"type": "string"}},
                                "required": ["en", "tr"],
                            },
                        },
                    },
                    "required": ["n", "pairs"],
                },
            }
        },
        "required": ["links"],
    }


def _find(text: str, piece: str, taken: list[tuple[int, int]]) -> tuple[int, int] | None:
    """Where `piece` is in `text` as whole words (any case), the first place not overlapping `taken`."""
    piece = " ".join(piece.split())
    if not piece or not re.search(r"\w", piece):
        return None
    pattern = r"(?<!\w)" + r"\s+".join(re.escape(w) for w in piece.split(" ")) + r"(?!\w)"
    for m in re.finditer(pattern, text, flags=re.IGNORECASE):
        if all(m.end() <= a or m.start() >= b for a, b in taken):
            return m.start(), m.end()
    return None


def locate(source: str, text: str, pieces: list[tuple[str, str]]) -> list[dict[str, int]]:
    """The pieces found in both sentences, as offsets; the rest are dropped."""
    taken_source: list[tuple[int, int]] = []
    taken_text: list[tuple[int, int]] = []
    out: list[dict[str, int]] = []
    for en, tr in pieces[:MAX_PAIRS]:
        s = _find(source, en, taken_source)
        t = _find(text, tr, taken_text)
        if s is None or t is None:
            continue
        taken_source.append(s)
        taken_text.append(t)
        out.append({"sourceStart": s[0], "sourceEnd": s[1], "targetStart": t[0], "targetEnd": t[1]})
    return sorted(out, key=lambda p: p["sourceStart"])


def fake_align(items: list[dict[str, Any]]) -> dict[str, Any]:
    """For browser tests (the stand-in translations repeat the English): each word linked to itself, no model."""
    out = []
    for item in items:
        words = [w for w in re.findall(r"[A-Za-z']+", item["source"]) if len(w) > 2]
        out.append({"id": item["id"], "pairs": locate(item["source"], item["text"], [(w, w) for w in words])})
    return {"ai": True, "items": out}


def align(
    items: list[dict[str, Any]],
    locale: str,
    model: LanguageModel | None,
    log: logging.Logger,
    keep_alive: Callable[[], None] = lambda: None,
) -> dict[str, Any]:
    """Links for every sentence it could align: [{id, pairs}]. Without the model, none."""
    language = LANGUAGE.get(locale)
    if model is None or language is None:
        return {"ai": False, "items": []}
    out: list[dict[str, Any]] = []
    for i in range(0, len(items), BATCH):
        batch = items[i : i + BATCH]
        numbered = "\n\n".join(
            f"{n + 1}.\nEnglish: {item['source']}\n{language}: {item['text']}" for n, item in enumerate(batch)
        )
        prompt = (
            f"Align these English sentences with their {language} translations.\n\n{EXAMPLE}\n\n{numbered}\n\n"
            "For each number, list the matching pieces as pairs of English and translation, as short as the example's."
        )
        keep_alive()
        try:
            answer = model.json(SYSTEM, prompt, _schema(len(batch)), max_tokens=300 + 260 * len(batch))
        except LanguageModelError as error:
            log.warning("language model unavailable", extra={"reason": str(error)})
            return {"ai": bool(out), "items": out}
        seen: set[int] = set()
        for link in answer.get("links", []):
            n = link.get("n")
            if not isinstance(n, int) or n in seen or not 1 <= n <= len(batch):
                continue
            seen.add(n)
            pieces = [
                (p["en"], p["tr"])
                for p in link.get("pairs", [])
                if isinstance(p, dict) and isinstance(p.get("en"), str) and isinstance(p.get("tr"), str)
            ]
            item = batch[n - 1]
            out.append({"id": item["id"], "pairs": locate(item["source"], item["text"], pieces)})
    return {"ai": True, "items": out}
