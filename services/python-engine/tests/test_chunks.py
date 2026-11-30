import logging
from typing import Any

from content_engine.translations.chunks import fake_chunks, translate_chunks
from content_engine.vocab.llm import LanguageModelError

LOG = logging.getLogger("t")

SENTENCE = {
    "blockId": "p1",
    "start": 0,
    "text": "Street lamps make the night sky brighter.",
    "translation": "Đèn đường làm cho bầu trời đêm sáng hơn.",
    "chunks": [
        {"start": 0, "end": 12, "role": "S", "source": "Street lamps"},
        {"start": 13, "end": 17, "role": "V", "source": "make"},
        {"start": 18, "end": 31, "role": "O", "source": "the night sky"},
        {"start": 32, "end": 40, "role": "C", "source": "brighter"},
    ],
}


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


def test_each_chunk_gets_its_translation_in_order() -> None:
    texts = ["Đèn đường", "làm cho", "bầu trời đêm", "sáng hơn"]
    model = Model([{"sentences": [{"n": 1, "chunks": [{"k": k + 1, "text": t} for k, t in enumerate(texts)]}]}])
    result = translate_chunks([SENTENCE], "vi", model, LOG)  # type: ignore[arg-type]
    assert result == {"ai": True, "items": [{"blockId": "p1", "start": 0, "texts": texts}]}
    # The model sees the whole sentence, its translation, and the chunks with their parts.
    assert "Vietnamese (whole sentence): Đèn đường" in model.prompts[0]
    assert "3. (object) the night sky" in model.prompts[0]


def test_a_sentence_with_a_chunk_left_out_is_skipped() -> None:
    model = Model([{"sentences": [{"n": 1, "chunks": [{"k": 1, "text": "Đèn đường"}]}]}])
    assert translate_chunks([SENTENCE], "vi", model, LOG)["items"] == []  # type: ignore[arg-type]


def test_without_the_model_nothing_is_translated() -> None:
    assert translate_chunks([SENTENCE], "vi", None, LOG) == {"ai": False, "items": []}
    failing = Model([LanguageModelError("down")])
    assert translate_chunks([SENTENCE], "vi", failing, LOG) == {"ai": False, "items": []}  # type: ignore[arg-type]


def test_the_test_stacks_stand_in_marks_each_chunk() -> None:
    [item] = fake_chunks([SENTENCE], "vi")["items"]
    assert item["texts"] == ["[VI] Street lamps", "[VI] make", "[VI] the night sky", "[VI] brighter"]
