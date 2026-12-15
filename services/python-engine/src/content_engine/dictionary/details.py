"""Word details (ADR 0044): meanings, word family and synonyms of a dictionary word, each with an example sentence.

Wiktionary gives the candidates (the API sends them); the local language model picks the ones a learner needs and
writes the examples. The marked word in each example is found from its [square brackets].
"""

import logging
import re
from collections.abc import Callable
from typing import Any

from ..vocab.llm import LanguageModel, LanguageModelError

POS_NAME = {"noun": "noun", "verb": "verb", "adj": "adjective", "adv": "adverb"}
POS_BACK = {"noun": "noun", "verb": "verb", "adjective": "adj", "adverb": "adv"}
MAX_MEANINGS = 3
MAX_PICKS = 4

SYSTEM = (
    "You write a learner's English dictionary for IELTS students (level B1 to B2). For a word you get its part of "
    "speech, its meanings, candidate synonyms and candidate words of the same family. Answer in JSON.\n"
    "- meanings: choose by number the 1 to 3 meanings a learner most needs, the most common one in today's everyday "
    "and academic English first. The meanings are listed by history, so the first is often NOT the most common "
    "(impact: 'a strong influence or effect' matters more than 'a collision'). Leave out technical, old or rare "
    "meanings. For each, one natural example sentence of 8 to 18 words that shows exactly that meaning, with the "
    "word (in any form) in [square brackets] exactly once.\n"
    "- synonyms: up to 4 candidates that can replace the word in the FIRST meaning's example and keep its meaning "
    "(decide the winner: choose, pick; not elect), with the same grammar after it (decide to study: choose to "
    "study, not pick to study). Never one that fits only another meaning, or is old, rare, rude or very formal. For "
    "each, write the first meaning's example again with the synonym in the word's place, the synonym in [square "
    "brackets].\n"
    "- family: up to 4 candidates of the same word family that a B2 learner meets, other parts of speech first "
    "(decide: decision, decisive, decisively). Never technical or rare words (impaction, impactor), or words made "
    "by adding inter-, intra-, multi-, sub- or -wide. Each with its part of speech and its own example sentence, "
    "the family word in [square brackets].\n"
    "Every sentence must be correct English (she accompanies, not she accompany). Use only the candidates given; "
    "leave a list empty when none fits."
)


def _schema() -> dict[str, Any]:
    example = {"type": "string", "maxLength": 240}
    return {
        "type": "object",
        "properties": {
            "meanings": {
                "type": "array",
                "minItems": 1,
                "maxItems": MAX_MEANINGS,
                "items": {
                    "type": "object",
                    "properties": {"n": {"type": "integer", "minimum": 1, "maximum": 9}, "example": example},
                    "required": ["n", "example"],
                },
            },
            "synonyms": {
                "type": "array",
                "maxItems": MAX_PICKS,
                "items": {
                    "type": "object",
                    "properties": {"word": {"type": "string"}, "example": example},
                    "required": ["word", "example"],
                },
            },
            "family": {
                "type": "array",
                "maxItems": MAX_PICKS,
                "items": {
                    "type": "object",
                    "properties": {
                        "word": {"type": "string"},
                        "pos": {"type": "string", "enum": ["noun", "verb", "adjective", "adverb"]},
                        "example": example,
                    },
                    "required": ["word", "pos", "example"],
                },
            },
        },
        "required": ["meanings", "synonyms", "family"],
    }


MARK = re.compile(r"\[([^\[\]]{1,60})\]")
# Irregular forms that don't start like their word (most do: bought, taught, chose).
IRREGULAR = {"go": {"went"}, "be": {"was", "were", "am", "is", "are"}}


def marked(text: Any, word: str) -> dict[str, Any] | None:
    """The sentence without its brackets and where the marked word is (code points), if it marks `word` once."""
    if not isinstance(text, str):
        return None
    text = " ".join(text.split())
    found = MARK.findall(text)
    if len(found) != 1:
        return None
    match = MARK.search(text)
    assert match is not None
    inner = match.group(1).strip()
    # The marked words must be the word in some form: they share its first letters (corporations, decided), or it
    # is a short word changed by its grammar (buy → bought): then at least its first letter, or a known irregular.
    stem = word.lower()[: min(4, max(1, len(word) - 1))]
    short = len(word) <= 4 and inner.lower()[:1] == word.lower()[:1]
    if not inner.lower().startswith(stem) and not short and inner.lower() not in IRREGULAR.get(word.lower(), set()):
        return None
    # Python counts code points, as the website does.
    sentence = text[: match.start()] + inner + text[match.end() :]
    if not 12 <= len(sentence) <= 240 or len(sentence.split()) < 4:
        return None
    return {"text": sentence, "start": match.start(), "end": match.start() + len(inner)}


def details_of(item: dict[str, Any], answer: dict[str, Any]) -> dict[str, Any]:
    """One word's details from the model's answer: only the candidates it was given, with usable examples."""
    word: str = item["word"]
    meanings_given: list[str] = item.get("meanings") or []
    out: dict[str, Any] = {"entryId": item["entryId"], "meanings": [], "synonyms": [], "family": []}
    seen: set[int] = set()
    for m in answer.get("meanings", []):
        n = m.get("n") if isinstance(m, dict) else None
        if not isinstance(n, int) or n in seen or not 1 <= n <= len(meanings_given):
            continue
        example = marked(m.get("example"), word)
        if example:
            seen.add(n)
            out["meanings"].append({"definition": meanings_given[n - 1], "example": example})
    synonyms = set(item.get("synonyms") or [])
    for s in answer.get("synonyms", []):
        w = s.get("word") if isinstance(s, dict) else None
        if isinstance(w, str) and w in synonyms and w not in [x["word"] for x in out["synonyms"]]:
            example = marked(s.get("example"), w)
            if example:
                out["synonyms"].append({"word": w, "example": example})
    family = set(item.get("family") or [])
    for f in answer.get("family", []):
        w = f.get("word") if isinstance(f, dict) else None
        pos = POS_BACK.get(f.get("pos", "")) if isinstance(f, dict) else None
        if isinstance(w, str) and w in family and pos and w not in [x["word"] for x in out["family"]]:
            example = marked(f.get("example"), w)
            if example:
                out["family"].append({"word": w, "pos": pos, "example": example})
    if not out["meanings"]:
        return {"entryId": item["entryId"], "error": "The local AI gave no meaning with a usable example."}
    out["synonyms"] = out["synonyms"][:MAX_PICKS]
    out["family"] = out["family"][:MAX_PICKS]
    return out


def _prompt(item: dict[str, Any]) -> str:
    meanings = "\n".join(f"{n}. {m}" for n, m in enumerate(item.get("meanings") or [], start=1))
    return (
        f"Word: {item['word']} ({POS_NAME.get(item['pos'], item['pos'])})\n"
        f"Meanings:\n{meanings}\n"
        f"Candidate synonyms: {', '.join(item.get('synonyms') or []) or '(none)'}\n"
        f"Candidate family words: {', '.join(item.get('family') or []) or '(none)'}"
    )


def make_details(
    items: list[dict[str, Any]],
    model: LanguageModel | None,
    log: logging.Logger,
    keep_alive: Callable[[int, int], None] = lambda done, total: None,
) -> dict[str, Any]:
    """Details for each word the model could do: [{entryId, meanings, synonyms, family} or {entryId, error}]."""
    if model is None:
        return {"ai": False, "items": []}
    out: list[dict[str, Any]] = []
    for done, item in enumerate(items):
        keep_alive(done, len(items))
        if not item.get("meanings"):
            out.append({"entryId": item["entryId"], "error": "Wiktionary has no meaning for this word."})
            continue
        try:
            answer = model.json(SYSTEM, _prompt(item), _schema(), max_tokens=900, temperature=0.4)
        except LanguageModelError as error:
            log.warning("language model unavailable", extra={"reason": str(error)})
            # Nothing more this time: the words left are asked again in the next batch.
            return {"ai": bool(out), "model": model.last_model, "items": out}
        out.append(details_of(item, answer))
    keep_alive(len(items), len(items))
    return {"ai": True, "model": model.last_model, "items": out}


def fake_details(items: list[dict[str, Any]]) -> dict[str, Any]:
    """For browser tests: a fixed example per word and its first candidates, no model. The real AI replaces them."""

    def example(w: str) -> dict[str, Any]:
        text = f"This is an example with {w} in it."
        at = text.index(w)
        return {"text": text, "start": at, "end": at + len(w)}

    out = []
    for item in items:
        word = item["word"]
        out.append(
            {
                "entryId": item["entryId"],
                "meanings": [{"definition": m, "example": example(word)} for m in (item.get("meanings") or [word])[:2]],
                "synonyms": [{"word": s, "example": example(s)} for s in (item.get("synonyms") or [])[:2]],
                "family": [{"word": f, "pos": "noun", "example": example(f)} for f in (item.get("family") or [])[:2]],
            }
        )
    return {"ai": True, "fake": True, "model": None, "items": out}
