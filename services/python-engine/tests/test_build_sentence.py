"""Build a sentence (ADR 0047): reading the model's prompts, the word check, checking a sentence, and the routes."""

import pytest

from content_engine.vocab.llm import LanguageModelError
from content_engine.writing.build_sentence import (
    FAKE_PROMPTS,
    BuildPromptError,
    FakePromptMaker,
    LlmPromptMaker,
    SentencePrompt,
    added_words,
    check_built,
    missing_words,
    parse_prompts,
    parts,
    usable,
)
from content_engine.writing.correctors import FakeCorrector
from content_engine.writing.server import BadRequest, build


def test_the_prompts_word_groups() -> None:
    assert parts("Who / greet / new hires / Monday morning?") == ["Who", "greet", "new hires", "Monday morning"]


def test_every_prompt_word_must_be_used_in_any_form() -> None:
    prompt = "Who / greet / new hires / Monday morning?"
    assert missing_words(prompt, "Who greets the new hires on Monday morning?") == []
    assert missing_words(prompt, "Who greeted the new hire on Monday morning?") == []  # other forms count
    assert missing_words(prompt, "Who meets the new hires on Monday?") == ["greet", "Monday morning"]


def test_an_answer_may_add_only_small_words() -> None:
    assert added_words("meet / colleagues / every day", "They meet their colleagues every day.") == ["They"]
    assert added_words("train / delay / if", "If the train is delayed, passengers get a refund.") == [
        "passengers",
        "get",
        "refund",
    ]
    assert added_words("What / equipment / new staff / receive / first day?", "What equipment does new staff "
                       "receive on their first day?") == []  # fmt: skip


def test_a_prompt_that_is_already_the_answer_is_dropped() -> None:
    assert not usable(
        SentencePrompt("She / has / never / tried / a / vegan restaurant", "She has never tried a vegan restaurant.")
    )
    assert usable(SentencePrompt("She / never / try / vegan restaurant", "She has never tried a vegan restaurant."))


def test_a_questions_prompt_gets_its_question_mark() -> None:
    made = parse_prompts(
        "PROMPT: tourists / arrive / hotel / already\nANSWER: Have tourists already arrived at the hotel?", usable
    )
    assert [p.prompt for p in made] == ["tourists / arrive / hotel / already?"]


def test_the_models_prompts_are_kept_only_when_their_answer_uses_every_word() -> None:
    text = (
        "1. PROMPT: Who / greet / new hires / Monday morning?\n"
        "ANSWER: Who greets the new hires on Monday morning?\n"
        "**PROMPT:** She / buy / laptop / last week\n"
        "**ANSWER:** She bought a phone last week.\n"  # leaves out "laptop": dropped
        "PROMPT: I / work\n"
        "ANSWER: I work.\n"  # too few word groups: dropped
        "PROMPT: Who / greet / new hires / Monday morning?\n"
        "ANSWER: Who greets the new hires on Monday morning?\n"  # a repeat: dropped
        "PROMPT: They / have / meeting / ten o'clock\n"
        "ANSWER: They have a meeting at ten o'clock.\n"
    )
    assert parse_prompts(text, usable) == [
        SentencePrompt("Who / greet / new hires / Monday morning?", "Who greets the new hires on Monday morning?"),
        SentencePrompt("They / have / meeting / ten o'clock", "They have a meeting at ten o'clock."),
    ]


class _Model:
    def __init__(self, answer: str | Exception) -> None:
        self.answer = answer
        self.prompts: list[str] = []

    def text(self, system: str, prompt: str, max_tokens: int, temperature: float = 0.2) -> str:
        self.prompts.append(prompt)
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer


def test_the_llm_writes_a_set_of_up_to_five_at_the_level_and_topic() -> None:
    good = "".join(f"PROMPT: {p.prompt}\nANSWER: {p.answer}\n" for p in FakePromptMaker().make("B1", "work"))
    model = _Model(good + "PROMPT: We / eat / lunch / noon\nANSWER: We eat lunch at noon.\n")
    made = LlmPromptMaker(model).make("B2", "work")  # type: ignore[arg-type]
    assert len(made) == 5
    assert "B2 learners" in model.prompts[0] and "the office" in model.prompts[0]
    with pytest.raises(BuildPromptError):
        LlmPromptMaker(_Model("PROMPT: a / b / c\nANSWER: nothing")).make("B1", "work")  # type: ignore[arg-type]
    with pytest.raises(BuildPromptError):
        LlmPromptMaker(_Model(LanguageModelError("down"))).make("B1", "work")  # type: ignore[arg-type]


def test_a_right_sentence_a_sentence_with_mistakes_and_one_missing_words() -> None:
    prompt = "She / buy / a new laptop / last week"
    right = check_built(prompt, "She bought a new laptop last week.", FakeCorrector())
    assert right["isCorrect"] is True and right["missing"] == []

    wrong = check_built(prompt, "She buyed a new laptop last week.", FakeCorrector())
    assert wrong["isCorrect"] is False and wrong["missing"] == []  # "buyed" is a form of "buy": used, but wrong
    correction = wrong["correction"]
    assert isinstance(correction, dict)
    assert [(i["original"], i["suggestion"]) for i in correction["issues"]] == [("buyed", "bought")]

    short = check_built(prompt, "She bought a laptop.", FakeCorrector())
    assert short["isCorrect"] is False and short["missing"] == ["a new laptop", "last week"]


def test_the_routes_check_what_they_get() -> None:
    made = build(FakePromptMaker(), FakeCorrector(), "/build-prompts", {"level": "A2", "topic": "work"})
    assert len(made["prompts"]) == 5  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        build(FakePromptMaker(), FakeCorrector(), "/build-prompts", {"level": "A2", "topic": "politics"})
    with pytest.raises(BadRequest):
        build(FakePromptMaker(), FakeCorrector(), "/build-prompts", {"level": 2, "topic": "work"})
    checked = build(None, FakeCorrector(), "/build-check", {"prompt": "I / go / work", "sentence": "I go to work."})
    assert checked["isCorrect"] is True
    with pytest.raises(ValueError):
        build(None, FakeCorrector(), "/build-check", {"prompt": "I / go / work", "sentence": "  "})
    with pytest.raises(ValueError):
        build(None, FakeCorrector(), "/build-check", {"prompt": "x" * 201, "sentence": "I go."})
    with pytest.raises(ValueError):
        build(None, FakeCorrector(), "/build-check", {"prompt": "I / go", "sentence": "word " * 51})


def test_a_bank_batch_skips_prompts_the_level_already_has() -> None:
    have = ["Who / greet / new hires / Monday morning?", "I / go / work / bus / every day"]
    made = FakePromptMaker().make("B1", "work", 5, have)
    assert [p.prompt for p in made] == [
        *(p.prompt for p in FAKE_PROMPTS if p.prompt not in have),
        "Tom / buy / 2 apples / the market",
        "Tom / buy / 3 apples / the market",
    ]
    again = FakePromptMaker().make("B1", "work", 1, [*have, *(p.prompt for p in made)])
    assert [p.prompt for p in again] == ["Tom / buy / 4 apples / the market"]
    good = "".join(f"PROMPT: {p.prompt}\nANSWER: {p.answer}\n" for p in FAKE_PROMPTS)
    model = _Model(good)
    made = LlmPromptMaker(model).make("B1", "work", 3, ["who / GREET / new hires / monday morning"])  # type: ignore[arg-type]
    assert [p.prompt for p in made] == [p.prompt for p in FAKE_PROMPTS[1:4]]
    assert "Don't repeat these existing exercises:\n- who / GREET" in model.prompts[0]


def test_the_worker_drafts_bank_prompts() -> None:
    from test_writing_bank import last, run  # the worker's test helpers

    api = run("writing.sentences", {"level": "A2", "topic": "work", "count": 2, "avoid": []}, fake_translations=True)
    assert last(api)[1]["result"] == {"ai": False, "prompts": [p.result() for p in FAKE_PROMPTS[:2]]}
    api = run("writing.sentences", {"level": "A2", "topic": "politics", "count": 2}, fake_translations=True)
    assert last(api)[1]["error"] == "invalid job payload"
