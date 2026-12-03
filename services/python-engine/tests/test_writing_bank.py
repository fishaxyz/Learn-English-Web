"""The writing bank's background work (ADR 0027): questions, hints and sample answers, drafted for an admin."""

import logging
from typing import Any

import pytest
from test_jobs import FakeApi
from test_vocab import model_answering

from content_engine.jobs import JobRunner
from content_engine.tts.providers import SilentFake
from content_engine.writing.bank import make_questions, make_samples
from content_engine.writing.correctors import CorrectorError, FakeCorrector, LlmCorrector

LOG = logging.getLogger("t")


class Repeating(FakeCorrector):
    """A model that keeps suggesting the same few questions."""

    def __init__(self, answers: list[str]) -> None:
        super().__init__()
        self.answers = answers
        self.avoided: list[list[str]] = []

    def question(self, level: str, topic: str | None = None, avoid: Any = ()) -> str:
        self.avoided.append(list(avoid))
        return self.answers.pop(0) if self.answers else "Why?"


def test_questions_skip_repeats_and_the_banks_latest_and_keep_the_job_alive() -> None:
    model = Repeating(["What is your job?", "what is your job", "Do you like rain?", "Is tea better?", "More?"])
    beats: list[int] = []
    made = make_questions(model, "B1", 2, None, ["Do you like rain"], keep_alive=lambda: beats.append(1))
    assert made == ["What is your job?", "Is tea better?"]
    # Each question is asked with everything so far to avoid.
    assert model.avoided[-1] == ["Do you like rain", "What is your job?"]
    assert len(beats) == 3  # between questions, not before the first


def test_a_model_that_only_repeats_itself_stops_after_a_few_tries() -> None:
    model = Repeating([])
    assert make_questions(model, "B1", 3, None, []) == ["Why?"]
    assert len(model.avoided) == 6


def test_the_fake_follows_a_topic_and_avoids_but_otherwise_takes_turns() -> None:
    fake = FakeCorrector()
    assert fake.question("A2", "music") == "What do you enjoy most about music?"
    assert (
        fake.question("A2", "music", ["What do you enjoy most about music?"]) == "How has music changed in your life?"
    )
    assert fake.question("A2", None, ["What do you usually eat for breakfast?"]) == "What did you do last weekend?"
    rotating = FakeCorrector()
    assert [rotating.question("A2") for _ in range(3)] == [
        "What do you usually eat for breakfast?",
        "What did you do last weekend?",
        "What do you usually eat for breakfast?",
    ]


def test_the_model_is_told_the_topic_and_what_to_avoid() -> None:
    calls: list[dict[str, Any]] = []
    corrector = LlmCorrector(model_answering({"question": "How do you relax"}, calls))
    assert corrector.question("B1", "free time", ["What is your hobby?"]) == "How do you relax?"
    prompt = calls[0]["messages"][-1]["content"]
    assert "Topic: free time." in prompt
    assert "- What is your hobby?" in prompt


def test_sample_answers_are_as_long_as_the_level_needs() -> None:
    calls: list[dict[str, Any]] = []
    answer = {
        "natural": "I'd go.",
        "natural_note": "Contractions.",
        "academic": "One would go.",
        "academic_note": "Formal.",
    }
    samples = make_samples(LlmCorrector(model_answering(answer, calls)), "Would you go?", "C1")
    assert samples == {
        "natural": {"text": "I'd go.", "note": "Contractions."},
        "academic": {"text": "One would go.", "note": "Formal."},
    }
    assert "about 170 to 220 words" in calls[0]["messages"][-1]["content"]
    with pytest.raises(CorrectorError):
        LlmCorrector(model_answering({**answer, "academic": " "})).samples("Would you go?", "A2")


def run(job_type: str, payload: dict[str, Any], **runner: Any) -> FakeApi:
    api = FakeApi({"id": "job-1", "type": job_type, "claimToken": "token-1", "attempt": 1, "payload": payload})
    JobRunner(api, SilentFake(), LOG, **runner).run_next()
    return api


def last(api: FakeApi) -> tuple[str, Any]:
    """The worker's last call to the API: its name and variables."""
    return api.calls[-1]


def test_the_worker_drafts_questions_hints_and_samples_with_the_fake() -> None:
    api = run("writing.questions", {"level": "C1", "count": 2, "topic": None, "avoid": []}, fake_translations=True)
    name, variables = last(api)
    assert name.startswith("Complete")
    assert variables is not None
    assert variables["result"] == {
        "ai": False,
        "questions": ["Should governments tax sugary drinks? Discuss.", "What makes a city a good place to live?"],
    }

    hints = {"questionId": "q-1", "question": "Why?", "level": "B1", "locale": "fr"}
    api = run("writing.hints", hints, fake_translations=True)
    result = last(api)[1]["result"]
    assert result["starter"] == {"text": "I usually...", "translation": "[FR] I usually..."}

    api = run("writing.samples", {"questionId": "q-1", "question": "Why?", "level": "B2"}, fake_translations=True)
    result = last(api)[1]["result"]
    assert result["academic"]["note"] == "Formal words, no contractions."


def test_the_worker_uses_the_local_model_and_fails_clearly_without_one() -> None:
    model = model_answering({"question": "Why do we travel?"})
    api = run("writing.questions", {"level": "B1", "count": 1, "avoid": []}, language_model=model)
    assert last(api)[1]["result"] == {"ai": True, "questions": ["Why do we travel?"]}

    api = run("writing.samples", {"questionId": "q", "question": "Why?", "level": "B1"})
    name, variables = last(api)
    assert name.startswith("Fail")
    assert variables is not None
    assert variables["retryable"] is False
    assert "LLM_BASE_URL" in str(variables["error"])

    # A model that's down is worth another try.
    api = run(
        "writing.hints",
        {"questionId": "q", "question": "Why?", "level": "B1", "locale": "vi"},
        language_model=model_answering(None),
    )
    assert last(api)[1]["retryable"] is True

    api = run("writing.questions", {"level": "A1", "count": 1}, fake_translations=True)
    assert last(api)[1]["error"] == "invalid job payload"


def test_rewordings_are_kept_for_the_api_to_flag() -> None:
    model = Repeating(["Why do people enjoy travelling?"])
    assert make_questions(model, "B1", 1, None, ["Why do people like travelling?"]) == [
        "Why do people enjoy travelling?"
    ]


def test_questions_naming_a_real_exam_are_asked_again() -> None:
    from content_engine.writing.correctors import refers_to_exam

    assert refers_to_exam("Some say cars should be banned. To what extent do you agree or disagree?")
    assert refers_to_exam("An IELTS Writing Task 2 question about cities")
    assert refers_to_exam("Discuss both views and give your opinion.")
    assert not refers_to_exam("Should cities ban cars? Why or why not?")
    assert not refers_to_exam("What do you think about the cafe culture in your town?")

    calls: list[dict[str, Any]] = []
    answers = iter([{"question": "IELTS: Do you agree?"}, {"question": "Why do people keep pets"}])

    class Model:
        def json(self, system: str, prompt: str, schema: dict[str, Any], max_tokens: int, temperature: float) -> Any:
            calls.append({"system": system})
            return next(answers)

    corrector = LlmCorrector(Model())  # type: ignore[arg-type]
    assert corrector.question("B1") == "Why do people keep pets?"
    assert len(calls) == 2
    assert "never copy or adapt a question from a real or published exam" in calls[0]["system"]


def test_hints_and_samples_naming_an_exam_are_left_out() -> None:
    hints = {
        "ideas": ["Think about IELTS band scores.", "Who keeps pets?"],
        "words": [{"text": "band score", "translation": "x"}, {"text": "loyal", "translation": "x"}],
        "structures": [],
        "starter": {"text": "I think...", "translation": "x"},
    }
    got = LlmCorrector(model_answering(hints)).hints("Why keep pets?", "B1", "vi")
    assert got.ideas == ["Who keeps pets?"]
    assert [w.text for w in got.words] == ["loyal"]
    answer = {"natural": "Pets are great.", "natural_note": "", "academic": "In IELTS terms…", "academic_note": ""}
    with pytest.raises(CorrectorError):
        LlmCorrector(model_answering(answer)).samples("Why keep pets?", "B1")
