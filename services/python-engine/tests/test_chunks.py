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


def test_each_chunk_gets_its_translation_in_order() -> None:
    model = Model(["1. Đèn đường\n2. làm cho\n3. bầu trời đêm\n4. sáng hơn"])
    result = translate_chunks([SENTENCE], "vi", model, LOG)  # type: ignore[arg-type]
    texts = ["Đèn đường", "làm cho", "bầu trời đêm", "sáng hơn"]
    assert result == {"ai": True, "items": [{"blockId": "p1", "start": 0, "texts": texts}]}
    # The model sees the whole sentence, its translation, the chunks with their parts, and how to answer.
    assert "Vietnamese (whole sentence): Đèn đường" in model.prompts[0]
    assert "3. (object) the night sky" in model.prompts[0]
    assert "Answer with exactly 4 lines" in model.prompts[0]


def test_numbered_lines_in_other_styles_are_read_too() -> None:
    answer = "Here you are:\n1) **Đèn đường**\n2: làm cho\n3 - “bầu trời đêm”\n4. sáng hơn\n4. ignored"
    [item] = translate_chunks([SENTENCE], "vi", Model([answer]), LOG)["items"]  # type: ignore[arg-type]
    assert item["texts"] == ["Đèn đường", "làm cho", "bầu trời đêm", "sáng hơn"]


def test_a_sentence_with_a_chunk_left_out_is_skipped() -> None:
    for answer in ["1. Đèn đường", "1. Đèn đường\n2. làm cho\n3. -\n4. sáng hơn"]:
        assert translate_chunks([SENTENCE], "vi", Model([answer]), LOG)["items"] == []  # type: ignore[arg-type]


def test_the_english_handed_back_is_not_a_translation() -> None:
    copied = "1. Street lamps\n2. make\n3. the night sky\n4. brighter"
    assert translate_chunks([SENTENCE], "vi", Model([copied]), LOG)["items"] == []  # type: ignore[arg-type]
    # A name kept as it is, among real translations, is fine.
    kept = "1. Street lamps\n2. làm cho\n3. bầu trời đêm\n4. sáng hơn"
    assert len(translate_chunks([SENTENCE], "vi", Model([kept]), LOG)["items"]) == 1  # type: ignore[arg-type]


def test_one_sentence_per_request() -> None:
    other = {**SENTENCE, "start": 50}
    model = Model(["1. a\n2. b\n3. c\n4. d", "1. e\n2. f\n3. g\n4. h"])
    result = translate_chunks([SENTENCE, other], "vi", model, LOG)  # type: ignore[arg-type]
    assert [i["texts"][0] for i in result["items"]] == ["a", "e"]
    assert len(model.prompts) == 2


def test_without_the_model_nothing_is_translated() -> None:
    assert translate_chunks([SENTENCE], "vi", None, LOG) == {"ai": False, "items": []}
    failing = Model([LanguageModelError("down")])
    assert translate_chunks([SENTENCE], "vi", failing, LOG) == {"ai": False, "items": []}  # type: ignore[arg-type]


def test_the_test_stacks_stand_in_marks_each_chunk() -> None:
    [item] = fake_chunks([SENTENCE], "vi")["items"]
    assert item["texts"] == ["[VI] Street lamps", "[VI] make", "[VI] the night sky", "[VI] brighter"]


class Recorder:
    """A language model that records who asked and answers nothing useful."""

    def __init__(self, name: str, calls: list[str]) -> None:
        self.name, self.calls = name, calls

    def text(self, system: str, prompt: str, max_tokens: int, temperature: float = 0.2) -> str:
        self.calls.append(self.name)
        return ""


def test_chunk_jobs_use_only_their_own_model() -> None:
    from test_jobs import FakeApi

    from content_engine.jobs import JobRunner
    from content_engine.tts.providers import SilentFake

    calls: list[str] = []
    big, small = Recorder("14b", calls), Recorder("4b", calls)
    sentence = {
        "blockId": "para-1",
        "start": 0,
        "text": "Birds sing.",
        "translation": "Chim hót.",
        "chunks": [{"start": 0, "end": 5, "role": "S", "source": "Birds"}],
    }
    job = {
        "id": "job-1",
        "type": "translations.chunks",
        "claimToken": "t",
        "attempt": 1,
        "payload": {"revisionId": "r", "locale": "vi", "sentences": [sentence]},
    }
    runner = JobRunner(
        FakeApi(job),
        SilentFake(),
        logging.getLogger("t"),
        language_model=big,
        chunk_language_model=small,  # type: ignore[arg-type]
    )
    runner.run_next()
    assert calls == ["4b"]
    # Without it, the main model isn't used for them: nothing is made.
    calls.clear()
    api = FakeApi(dict(job))
    JobRunner(api, SilentFake(), logging.getLogger("t"), language_model=big).run_next()  # type: ignore[arg-type]
    assert calls == []
    _, variables = api.calls[-1]
    assert variables is not None and variables["result"] == {"ai": False, "items": []}
