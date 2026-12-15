"""Word details (ADR 0044): the model's examples are checked, and only the candidates it was given are kept."""

import logging
from typing import Any

from content_engine.dictionary.details import details_of, fake_details, make_details, marked
from content_engine.vocab.llm import LanguageModelError

ITEM = {
    "entryId": "e1",
    "word": "decide",
    "pos": "verb",
    "meanings": ["To resolve; to settle.", "To make a judgment."],
    "synonyms": ["choose", "pick"],
    "family": ["decision", "decisive"],
}


def test_marked_finds_the_word_in_brackets_in_any_form() -> None:
    assert marked("She [decided] to study abroad next year.", "decide") == {
        "text": "She decided to study abroad next year.",
        "start": 4,
        "end": 11,
    }
    # Code points, as the website counts them.
    found = marked("Café owners [decide] their own prices.", "decide")
    assert found is not None and found["text"][found["start"] : found["end"]] == "decide"
    # A short word changed by its grammar (go → went).
    assert marked("They [went] home after the long meeting.", "go") is not None


def test_marked_refuses_missing_doubled_or_other_words() -> None:
    assert marked("She decided to study abroad next year.", "decide") is None
    assert marked("She [decided] to [decide] again next week.", "decide") is None
    assert marked("She [chose] to study abroad next year.", "decide") is None
    assert marked("[Decide].", "decide") is None
    assert marked(None, "decide") is None


def test_details_keep_only_given_candidates_and_usable_examples() -> None:
    answer = {
        "meanings": [
            {"n": 2, "example": "Judges [decide] who wins after the final round."},
            {"n": 2, "example": "A repeated meaning is [decided] once only."},
            {"n": 7, "example": "There is no seventh [decision] here at all."},
            {"n": 1, "example": "No brackets in this sentence at all here."},
        ],
        "synonyms": [
            {"word": "choose", "example": "Judges [choose] who wins after the final round."},
            {"word": "elect", "example": "Judges [elect] who wins after the final round."},
        ],
        "family": [
            {"word": "decision", "pos": "noun", "example": "Her [decision] surprised the whole family."},
            {"word": "decisive", "pos": "pronoun", "example": "A [decisive] win for the home team."},
        ],
    }
    out = details_of(ITEM, answer)
    assert [m["definition"] for m in out["meanings"]] == ["To make a judgment."]
    assert [s["word"] for s in out["synonyms"]] == ["choose"]
    assert out["family"] == [
        {
            "word": "decision",
            "pos": "noun",
            "example": {"text": "Her decision surprised the whole family.", "start": 4, "end": 12},
        }
    ]
    assert details_of(ITEM, {"meanings": [], "synonyms": [], "family": []}) == {
        "entryId": "e1",
        "error": "The local AI gave no meaning with a usable example.",
    }


class Model:
    def __init__(self, answers: list[Any]) -> None:
        self.answers = answers
        self.last_model: str | None = "qwen3-4b-2507"
        self.prompts: list[str] = []

    def json(self, system: str, prompt: str, schema: dict[str, Any], max_tokens: int, temperature: float) -> Any:
        self.prompts.append(prompt)
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer


def test_make_details_names_the_model_and_stops_when_it_goes_away() -> None:
    good = {"meanings": [{"n": 1, "example": "They will [decide] the winner tonight."}], "synonyms": [], "family": []}
    model = Model([good, LanguageModelError("down")])
    steps: list[tuple[int, int]] = []
    second = {**ITEM, "entryId": "e2"}
    result = make_details([ITEM, second], model, logging.getLogger("t"), lambda d, t: steps.append((d, t)))  # type: ignore[arg-type]
    assert result["ai"] is True and result["model"] == "qwen3-4b-2507"
    assert [i["entryId"] for i in result["items"]] == ["e1"]
    assert "Candidate synonyms: choose, pick" in model.prompts[0]
    assert steps == [(0, 2), (1, 2)]
    assert make_details([ITEM], None, logging.getLogger("t")) == {"ai": False, "items": []}


def test_fake_details_mark_each_word() -> None:
    out = fake_details([ITEM])
    assert out["fake"] is True
    meaning = out["items"][0]["meanings"][0]["example"]
    assert meaning["text"][meaning["start"] : meaning["end"]] == "decide"
    synonym = out["items"][0]["synonyms"][0]["example"]
    assert synonym["text"][synonym["start"] : synonym["end"]] == "choose"
