import logging
from typing import Any

from content_engine.translations.align import align, fake_align, locate
from content_engine.vocab.llm import LanguageModelError

LOG = logging.getLogger("t")


class Model:
    def __init__(self, answers: list[Any]) -> None:
        self.answers = answers
        self.prompts: list[str] = []

    def json(self, system: str, prompt: str, schema: dict[str, Any], max_tokens: int) -> dict[str, Any]:
        self.prompts.append(prompt)
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer  # type: ignore[no-any-return]


SOURCE = "Many species came to rely on darkness."
TEXT = "Nhiều loài đã phụ thuộc vào bóng tối."


def test_pieces_are_kept_only_where_they_really_are_as_whole_words() -> None:
    pairs = locate(
        SOURCE,
        TEXT,
        [
            ("rely on", "phụ thuộc vào"),
            ("darkness", "Bóng tối"),  # any case
            ("species", "loài"),
            ("came", "đến"),  # not in the translation: dropped
            ("on", "vào"),  # overlaps a kept piece on both sides: dropped
            ("spec", "loài"),  # not a whole word: dropped
        ],
    )
    got = [(SOURCE[p["sourceStart"] : p["sourceEnd"]], TEXT[p["targetStart"] : p["targetEnd"]]) for p in pairs]
    assert got == [("species", "loài"), ("rely on", "phụ thuộc vào"), ("darkness", "bóng tối")]


def test_the_model_aligns_a_few_sentences_at_a_time() -> None:
    items = [{"id": "a", "source": SOURCE, "text": TEXT}, {"id": "b", "source": "It is dark.", "text": "Trời tối."}]
    model = Model([{"links": [{"n": 1, "pairs": [{"en": "darkness", "tr": "bóng tối"}]}, {"n": 2, "pairs": []}]}])
    result = align(items, "vi", model, LOG)  # type: ignore[arg-type]
    assert result["ai"] is True
    assert result["items"][0] == {
        "id": "a",
        "pairs": [
            {
                "sourceStart": SOURCE.index("darkness"),
                "sourceEnd": SOURCE.index("darkness") + len("darkness"),
                "targetStart": TEXT.index("bóng tối"),
                "targetEnd": TEXT.index("bóng tối") + len("bóng tối"),
            }
        ],
    }
    assert result["items"][1] == {"id": "b", "pairs": []}
    assert "Vietnamese: Nhiều loài" in model.prompts[0]


def test_without_the_model_nothing_is_linked() -> None:
    assert align([{"id": "a", "source": SOURCE, "text": TEXT}], "vi", None, LOG) == {"ai": False, "items": []}
    failing = Model([LanguageModelError("down")])
    assert align([{"id": "a", "source": SOURCE, "text": TEXT}], "vi", failing, LOG) == {  # type: ignore[arg-type]
        "ai": False,
        "items": [],
    }


def test_the_test_stacks_stand_in_links_each_word_to_itself() -> None:
    [item] = fake_align([{"id": "a", "source": "Her commute is long.", "text": "[VI] Her commute is long."}])["items"]
    text = "[VI] Her commute is long."
    assert [text[p["targetStart"] : p["targetEnd"]] for p in item["pairs"]] == ["Her", "commute", "long"]
