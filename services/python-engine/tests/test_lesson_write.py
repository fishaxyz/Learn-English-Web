"""Auto Create Lesson (ADR 0029): the passage is written outline first, then paragraph by paragraph, checked."""

import json
import logging
from typing import Any

import httpx
import pytest
from test_jobs import FakeApi

from content_engine.jobs import AI_TYPES, JOB_TYPES, JobRunner
from content_engine.lessons.write import WritingError, fake_lesson, write_lesson
from content_engine.tts.providers import SilentFake
from content_engine.vocab.llm import LanguageModel

LOG = logging.getLogger("t")
GOOD = "Bees use the sun to find their way home. " * 10  # 90 words: right for 400 words in 4 paragraphs


def model_answering(answers: list[Any], prompts: list[str]) -> LanguageModel:
    """A stand-in for llama.cpp that gives these answers in turn (None: the server is down)."""

    def handle(request: httpx.Request) -> httpx.Response:
        prompts.append(json.loads(request.content)["messages"][-1]["content"])
        answer = answers.pop(0)
        if answer is None:
            raise httpx.ConnectError("refused")
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(answer)}}]})

    return LanguageModel("http://llm.test/v1", "qwen3-14b", 5, transport=httpx.MockTransport(handle))


OUTLINE: dict[str, Any] = {
    "title": "How Bees Find Their Way",
    "summary": "How honeybees use the sun and landmarks.",
    "paragraphs": ["The sun as a compass", "Landmarks", "The waggle dance", "What we still don't know"],
}


def test_writes_the_outline_then_each_paragraph_with_the_plan_and_the_one_before() -> None:
    prompts: list[str] = []
    answers = [OUTLINE] + [{"text": f"A. {GOOD}"} for _ in range(4)]
    beats: list[int] = []
    written = write_lesson(
        model_answering(answers, prompts), "bees", "B2", 400, True, ["Old Lesson"], LOG, lambda: beats.append(1)
    )
    assert written.title == "How Bees Find Their Way"
    assert written.paragraphs == [GOOD.strip()] * 4  # the stray "A." is taken off
    assert len(beats) == 4
    assert "academic reading test" in prompts[0] and "- Old Lesson" in prompts[0]
    assert "Write paragraph 2 of 4: Landmarks" in prompts[2]
    assert "The paragraph before it:" in prompts[2]
    assert "About 100 words" in prompts[1]


def test_paragraphs_naming_an_exam_or_the_wrong_length_are_asked_again() -> None:
    prompts: list[str] = []
    answers = [
        {**OUTLINE, "paragraphs": OUTLINE["paragraphs"][:2]},
        {"text": "In the IELTS test, bees are a topic. " * 10},  # names an exam: asked again
        {"text": GOOD},
        {"text": "Too short."},  # asked again; kept only if nothing better comes
        {"text": "Still short."},
        {"text": "Short again."},
    ]
    written = write_lesson(model_answering(answers, prompts), "bees", "B2", 400, False, [], LOG)
    assert written.paragraphs == [GOOD.strip(), "Too short."]
    assert len(prompts) == 6


def test_a_model_that_is_down_or_useless_fails_clearly() -> None:
    with pytest.raises(WritingError):
        write_lesson(model_answering([None], []), "bees", "B1", 400, False, [], LOG)
    with pytest.raises(WritingError):  # an exam name in the title
        write_lesson(model_answering([{**OUTLINE, "title": "IELTS Reading 3"}], []), None, "B1", 400, False, [], LOG)


def test_the_worker_runs_it_with_the_fake_and_counts_it_as_ai_work() -> None:
    assert "lessons.write" in JOB_TYPES and "lessons.write" in AI_TYPES
    job: dict[str, Any] = {
        "id": "job-1",
        "type": "lessons.write",
        "claimToken": "token-1",
        "attempt": 1,
        "payload": {"revisionId": "r", "topic": "tea", "level": "B1", "words": 600, "examStyle": False},
    }
    api = FakeApi(job)
    JobRunner(api, SilentFake(), LOG, fake_translations=True).run_next()
    name, variables = api.calls[-1]
    assert name.startswith("Complete")
    assert variables is not None
    result: Any = variables["result"]
    assert result["ai"] is False and result["title"] == "A Short Reading About Tea"
    assert len(result["paragraphs"]) == 5
    assert fake_lesson(None, "A2", 400).title == "A Short Reading About Bees"

    # No model set up: a clear, final failure.
    api = FakeApi({**job, "payload": {**job["payload"], "words": 400}})
    JobRunner(api, SilentFake(), LOG).run_next()
    name, variables = api.calls[-1]
    assert name.startswith("Fail") and variables is not None and variables["retryable"] is False
