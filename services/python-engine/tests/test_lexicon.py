"""Lexical items suggested by the local AI (ADR 0031): checked, deduplicated, and fixed for the browser tests."""

import json
import logging
from typing import Any

import httpx
from test_jobs import FakeApi

from content_engine.jobs import AI_TYPES, JOB_TYPES, JobRunner
from content_engine.lexicon.suggest import build_items, suggest_items
from content_engine.tts.providers import SilentFake
from content_engine.vocab.llm import LanguageModel

LOG = logging.getLogger("t")
BLOCKS = [{"blockId": "a", "text": "Artificial light disrupts migratory birds, and habitat loss makes it worse."}]


def model_answering(answer: Any, prompts: list[str]) -> LanguageModel:
    def handle(request: httpx.Request) -> httpx.Response:
        prompts.append(json.loads(request.content)["messages"][-1]["content"])
        if answer is None:
            raise httpx.ConnectError("refused")
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(answer)}}]})

    return LanguageModel("http://llm.test/v1", "qwen3-14b", 5, transport=httpx.MockTransport(handle))


ITEM = {
    "text": "habitat loss",
    "kind": "COLLOCATION",
    "part_of_speech": "n",
    "definition": "When animals lose the places where they live.",
    "meaning": "mất môi trường sống",
    "usage": "habitat loss + threatens + species",
    "example": "Artificial light disrupts migratory birds, and habitat loss makes it worse.",
    "synonyms": ["habitat destruction"],
}


def test_asks_with_the_passage_level_language_and_what_the_lesson_has() -> None:
    prompts: list[str] = []
    result = suggest_items(BLOCKS, "B2", "vi", ["disrupt"], model_answering({"items": [ITEM]}, prompts), LOG)
    assert result["ai"] is True
    assert result["items"] == [
        {
            "text": "habitat loss",
            "kind": "COLLOCATION",
            "partOfSpeech": "n",
            "definition": "When animals lose the places where they live.",
            "meaning": "mất môi trường sống",
            "usage": "habitat loss + threatens + species",
            "example": ITEM["example"],
            "synonyms": ["habitat destruction"],
        }
    ]
    assert "CEFR B2" in prompts[0] and "Vietnamese" in prompts[0] and "- disrupt" in prompts[0]
    assert "migratory birds" in prompts[0]


def test_leaves_out_repeats_items_the_lesson_has_and_bad_kinds() -> None:
    answer = {
        "items": [
            ITEM,
            {**ITEM, "text": "Habitat Loss"},  # a repeat
            {**ITEM, "text": "disrupt", "kind": "KEYWORD"},  # already in the lesson
            {**ITEM, "text": "light", "kind": "NOUN"},  # not a kind
            {**ITEM, "text": "  "},
        ]
    }
    assert [i["text"] for i in build_items(answer, ["disrupt"])] == ["habitat loss"]


def test_without_the_model_there_are_none() -> None:
    assert suggest_items(BLOCKS, "B1", "vi", [], None, LOG) == {"ai": False, "items": []}
    assert suggest_items(BLOCKS, "B1", "vi", [], model_answering(None, []), LOG) == {"ai": False, "items": []}


def test_the_worker_runs_it_with_the_fake_and_counts_it_as_ai_work() -> None:
    assert "lexicon.suggest" in JOB_TYPES and "lexicon.suggest" in AI_TYPES
    job: dict[str, Any] = {
        "id": "job-1",
        "type": "lexicon.suggest",
        "claimToken": "token-1",
        "attempt": 1,
        "payload": {"revisionId": "r", "language": "vi", "level": "B2", "blocks": BLOCKS, "avoid": ["artificial"]},
    }
    api = FakeApi(job)
    JobRunner(api, SilentFake(), LOG, fake_translations=True).run_next()
    name, variables = api.calls[-1]
    assert name.startswith("Complete")
    assert variables is not None
    result: Any = variables["result"]
    assert [i["text"] for i in result["items"]] == ["migratory", "disrupts"]
