import logging
from typing import Any

import httpx
from test_jobs import FakeApi

from content_engine.dictionary.translate import fake_word_translations, translate_words
from content_engine.dictionary.words import lesson_phrases, lesson_words
from content_engine.jobs import JobRunner
from content_engine.tts.providers import ProviderError, SilentFake, Speech
from content_engine.vocab.llm import LanguageModelError

LOG = logging.getLogger("t")


def test_lesson_words_are_content_words_with_base_form_part_of_speech_and_form() -> None:
    text = "That rhythm has been disrupted. Birds face greater dangers, and Marsh counts the insects."
    words = lesson_words([{"blockId": "p1", "text": text}])
    by_surface = {w["surface"]: w for w in words}
    assert by_surface["disrupted"] == {
        "blockId": "p1",
        "start": text.index("disrupted"),
        "end": text.index("disrupted") + len("disrupted"),
        "surface": "disrupted",
        "lemma": "disrupt",
        "pos": "verb",
        "form": "past participle of",
    }
    assert by_surface["dangers"]["form"] == "plural of"
    assert by_surface["greater"]["form"] == "comparative of"
    assert by_surface["rhythm"]["form"] is None
    # Small words and names get no card.
    assert not {"That", "has", "been", "and", "the", "Marsh"} & set(by_surface)


def test_offsets_are_code_points() -> None:
    text = "Café 😀 owners suffered."
    [*_, suffered] = lesson_words([{"blockId": "p1", "text": text}])
    assert text[suffered["start"] : suffered["end"]] == "suffered"


def test_lesson_phrases_find_verbs_with_their_particles_even_split_and_runs_of_words() -> None:
    text = "Birds relied on the dark. The light took it away. We look forward to it, in terms of cost."
    phrases = lesson_phrases([{"blockId": "p1", "text": text}])
    verbs = {p["lemma"]: p for p in phrases if p["pos"] == "verb"}
    took, away = text.index("took"), text.index("away")
    assert verbs["take away"] == {
        "blockId": "p1",
        "parts": [{"start": took, "end": took + 4}, {"start": away, "end": away + 4}],
        "surface": "took … away",
        "lemma": "take away",
        "pos": "verb",
        "form": "past tense of",
    }
    relied = text.index("relied on")
    assert verbs["rely on"]["parts"] == [{"start": relied, "end": relied + len("relied on")}]
    assert verbs["rely on"]["form"] == "past tense of"
    runs = {p["lemma"] for p in phrases}
    assert {"look forward to", "in terms of"} <= runs
    # Never across punctuation.
    assert "dark the" not in runs and "it in" not in runs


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


ITEMS: list[dict[str, Any]] = [
    {"entryId": "e1", "word": "disrupt", "pos": "verb", "definition": "To interrupt."},
    {"entryId": "e2", "word": "habitat", "pos": "noun", "definition": None},
]


def test_vietnamese_drafts_one_per_word() -> None:
    model = Model([{"translations": [{"n": 2, "text": " môi trường sống. "}, {"n": 1, "text": "làm gián đoạn"}]}])
    result = translate_words(ITEMS, model, LOG)  # type: ignore[arg-type]
    assert result == {
        "ai": True,
        "items": [{"entryId": "e2", "text": "môi trường sống"}, {"entryId": "e1", "text": "làm gián đoạn"}],
    }
    assert "1. disrupt (verb): To interrupt." in model.prompts[0]
    assert "2. habitat (noun)" in model.prompts[0]


def test_without_the_model_no_drafts_and_fake_ones_for_tests() -> None:
    assert translate_words(ITEMS, None, LOG) == {"ai": False, "items": []}
    down = Model([LanguageModelError("down")])
    assert translate_words(ITEMS, down, LOG) == {"ai": False, "items": []}  # type: ignore[arg-type]
    fake = fake_word_translations(ITEMS)
    assert fake["fake"] is True and fake["items"][0] == {"entryId": "e1", "text": "[VI] disrupt"}


class Counted(SilentFake):
    """Silent audio, with a month's character usage to check against."""

    def __init__(self, used: int, limit: int, refuse: str | None = None) -> None:
        self.used, self.limit, self.refuse = used, limit, refuse
        self.said: list[tuple[str, str]] = []

    def usage(self) -> tuple[int, int] | None:
        return (self.used, self.limit)

    def synthesize(self, text: str, voice_id: str, model_id: str | None = None) -> Speech:
        if text == self.refuse:
            raise ProviderError("ElevenLabs answered 422", retryable=False)
        self.said.append((text, voice_id))
        return super().synthesize(text, voice_id, model_id)


def voice_job(*words: str) -> dict[str, Any]:
    return {
        "id": "job-1",
        "type": "dictionary.voice",
        "claimToken": "token-1",
        "attempt": 1,
        "payload": {
            "modelId": "eleven_multilingual_v2",
            "stopAt": 0.95,
            "items": [
                {"entryId": f"e{n}", "word": w, "accent": accent, "voiceId": f"v-{accent}"}
                for n, w in enumerate(words)
                for accent in ("uk", "us")
            ],
        },
    }


def run(job: dict[str, Any], provider: SilentFake) -> dict[str, Any]:
    api = FakeApi(job)
    runner = JobRunner(api, provider, LOG, upload_transport=httpx.MockTransport(lambda _: httpx.Response(201)))
    assert runner.run_next() is True
    name, variables = api.calls[-1]
    assert name.startswith("Complete") and variables is not None
    result = variables["result"]
    assert isinstance(result, dict)
    return result


def test_voices_each_word_in_uk_and_us_and_counts_the_characters() -> None:
    provider = Counted(used=1000, limit=100_000)
    result = run(voice_job("disrupt", "habitat"), provider)
    assert provider.said == [("disrupt", "v-uk"), ("disrupt", "v-us"), ("habitat", "v-uk"), ("habitat", "v-us")]
    assert [(f["entryId"], f["accent"], f["mimeType"]) for f in result["files"]] == [
        ("e0", "uk", "audio/wav"),
        ("e0", "us", "audio/wav"),
        ("e1", "uk", "audio/wav"),
        ("e1", "us", "audio/wav"),
    ]
    assert result["usage"] == {"used": 1000 + 2 * 7 + 2 * 7, "limit": 100_000}
    assert result["paused"] is False and result["failed"] == []
    assert result["provider"] == "fake"  # the provider that made the files (SilentFake's name)


def test_stops_before_95_percent_of_the_months_characters() -> None:
    provider = Counted(used=9_490, limit=10_000)  # room for 9 characters
    result = run(voice_job("disrupt", "habitat"), provider)
    assert provider.said == [("disrupt", "v-uk")]
    assert result["paused"] is True and len(result["files"]) == 1
    already = Counted(used=9_600, limit=10_000)
    assert run(voice_job("disrupt"), already)["files"] == [] and already.said == []


def test_a_word_the_provider_refuses_is_reported_and_the_rest_go_on() -> None:
    result = run(voice_job("disrupt", "habitat"), Counted(0, 100_000, refuse="disrupt"))
    assert [f["entryId"] for f in result["files"]] == ["e1", "e1"]
    assert result["failed"] == [
        {"entryId": "e0", "error": "ElevenLabs answered 422"},
        {"entryId": "e0", "error": "ElevenLabs answered 422"},
    ]


def test_the_fake_provider_has_no_usage_so_nothing_stops() -> None:
    result = run(voice_job("disrupt"), SilentFake())
    assert result["usage"] is None and len(result["files"]) == 2
