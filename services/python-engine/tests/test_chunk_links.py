import logging
from typing import Any

from content_engine.translations.chunk_links import fake_chunk_links, link_chunks
from content_engine.vocab.llm import LanguageModelError

LOG = logging.getLogger("t")

SOURCE = "For most of the Earth's history, the planet followed a reliable rhythm."
TEXT = "Trong phần lớn lịch sử Trái Đất, hành tinh này tuân theo một nhịp điệu đáng tin cậy."
CHUNKS = [
    {"start": 0, "end": 31, "source": "For most of the Earth's history"},
    {"start": 33, "end": 43, "source": "the planet"},
    {"start": 44, "end": 52, "source": "followed"},
    {"start": 53, "end": 70, "source": "a reliable rhythm"},
]
ITEM = {"id": "t1", "source": SOURCE, "text": TEXT, "chunks": CHUNKS}


class Model:
    """Answers each request with the next plain-text answer (numbered lines, ADR 0039)."""

    def __init__(self, answers: list[Any]) -> None:
        self.answers = answers
        self.prompts: list[str] = []

    def text(self, system: str, prompt: str, max_tokens: int, temperature: float = 0.2) -> str:
        self.prompts.append(prompt)
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return str(answer)


def pieces(*texts: str) -> str:
    return "\n".join(f"{k}. {t}" for k, t in enumerate(texts, start=1))


def test_each_chunk_gets_the_piece_of_the_translation_that_means_it() -> None:
    model = Model(
        [pieces("Trong phần lớn lịch sử Trái Đất,", "hành tinh này", "tuân theo", "một nhịp điệu đáng tin cậy")]
    )
    [item] = link_chunks([ITEM], "vi", model, LOG)["items"]  # type: ignore[arg-type]
    got = [(SOURCE[x["start"] : x["end"]], TEXT[x["targetStart"] : x["targetEnd"]]) for x in item["links"]]
    assert got == [
        ("For most of the Earth's history", "Trong phần lớn lịch sử Trái Đất"),  # trailing comma trimmed
        ("the planet", "hành tinh này"),
        ("followed", "tuân theo"),
        ("a reliable rhythm", "một nhịp điệu đáng tin cậy"),
    ]
    assert "1. For most of the Earth's history" in model.prompts[0]


def test_pieces_that_are_not_really_there_or_overlap_are_dropped() -> None:
    model = Model([pieces("Trong phần lớn lịch sử", "hành tinh đó", "lịch sử", "-")])
    [item] = link_chunks([ITEM], "vi", model, LOG)["items"]  # type: ignore[arg-type]
    # "hành tinh đó" isn't in the translation; "lịch sử" was taken by chunk 1; chunk 4 had no piece.
    assert [TEXT[x["targetStart"] : x["targetEnd"]] for x in item["links"]] == ["Trong phần lớn lịch sử"]


def test_without_the_model_nothing_is_linked() -> None:
    assert link_chunks([ITEM], "vi", None, LOG) == {"ai": False, "items": []}
    failing = Model([LanguageModelError("down")])
    assert link_chunks([ITEM], "vi", failing, LOG) == {"ai": False, "items": []}  # type: ignore[arg-type]


def test_the_test_stacks_stand_in_links_each_chunk_to_itself() -> None:
    text = f"[VI] {SOURCE}"
    [item] = fake_chunk_links([{**ITEM, "text": text}])["items"]
    assert [text[x["targetStart"] : x["targetEnd"]] for x in item["links"]][:2] == [
        "For most of the Earth's history",
        "the planet",
    ]
