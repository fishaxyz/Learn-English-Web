"""Build your own answer (ADR 0042, update): reading Qwen3-4B's labelled answer, and the service's route."""

import pytest

from content_engine.speaking.build import FakeAnswerBuilder, clean_ideas, parse_built
from content_engine.writing.server import BadRequest, build_answer


def test_the_answer_its_fixes_and_a_tip() -> None:
    made = parse_built(
        "**ANSWER:** I work full time as a web developer. Sometimes I feel exhausted.\n"
        "FIXES:\n"
        '- "developer website" → "web developer": the usual word order\n'
        "- 'exhausted of' -> 'exhausted from': the right preposition\n"
        "- nothing to see here\n"
        "TIP: Give a reason for each idea."
    )
    assert made is not None
    assert made.answer == "I work full time as a web developer. Sometimes I feel exhausted."
    assert [(f.before, f.after, f.why) for f in made.fixes] == [
        ("developer website", "web developer", "the usual word order"),
        ("exhausted of", "exhausted from", "the right preposition"),
    ]
    assert made.tip == "Give a reason for each idea."
    assert parse_built("FIXES:\n- a → b") is None  # no answer


def test_the_learners_lines() -> None:
    assert clean_ideas(["- I work full time", "", "2. Sometimes tired "]) == ["I work full time", "Sometimes tired"]
    with pytest.raises(ValueError):
        clean_ideas(["", "  "])
    with pytest.raises(ValueError):
        clean_ideas(["x" * 301])


def test_the_route_checks_what_it_gets() -> None:
    body: dict[str, object] = {"question": "Do you work?", "level": "B1", "part": 1, "ideas": ["I work full time"]}
    result = build_answer(FakeAnswerBuilder(), body)
    assert result["answer"] == "Well, I work full time. (B1, part 1)"
    assert result["tip"]
    with pytest.raises(BadRequest):
        build_answer(FakeAnswerBuilder(), {**body, "level": "C2"})
    with pytest.raises(ValueError):
        build_answer(FakeAnswerBuilder(), {**body, "ideas": []})
