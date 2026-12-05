"""The Writing check (ADR 0026): positions, labels and reasons from ERRANT; review and rewrites; hints; the fake
corrector; the HTTP service."""

import json
import logging
import threading
import urllib.error
import urllib.request
from collections.abc import Callable, Iterator, Sequence
from http.server import ThreadingHTTPServer

import httpx
import pytest

from content_engine.vocab.llm import LanguageModel
from content_engine.writing.check import MAX_WORDS, TooLong, check_writing, review_writing, rewrite_writing
from content_engine.writing.correctors import (
    Correction,
    Corrector,
    CorrectorError,
    FakeCorrector,
    Hints,
    LlmCorrector,
    Note,
    Relevance,
    Review,
    Rewrite,
    Rewrites,
    Structure,
    Translated,
    _hints_from,
)
from content_engine.writing.server import WritingSettings, make_corrector, make_handler


class Fixed:
    """A corrector that answers what it's told, and remembers what it was asked."""

    def __init__(self, corrected: str, notes: list[Note] | None = None) -> None:
        self.correction = Correction(corrected, notes or [])
        self.asked: list[tuple[str, str | None]] = []

    def correct(self, text: str) -> Correction:
        self.asked.append(("correct", text))
        return self.correction

    def review(self, text: str, question: str | None) -> Review:
        self.asked.append(("review", question))
        return Review("Nice work!", Relevance("PARTLY", "Say why, too."))

    def rewrite(self, text: str, question: str | None) -> Rewrites:
        self.asked.append(("rewrite", question))
        return Rewrites(Rewrite("Natural one.", "n"), Rewrite("Academic one.", "a"))

    def question(self, level: str, topic: str | None = None, avoid: Sequence[str] = ()) -> str:
        return f"A {level} question?"

    def hints(self, question: str, level: str, language: str) -> Hints:
        return Hints(["Idea?"], [Translated("word", f"{language} word")], [], Translated("I...", "..."))

    def samples(self, question: str, level: str) -> Rewrites:
        return Rewrites(Rewrite("Natural.", "n"), Rewrite("Academic.", "a"))


def issues(text: str, corrected: str, notes: list[Note] | None = None) -> list[dict[str, object]]:
    return check_writing(text, Fixed(corrected, notes))["issues"]  # type: ignore[return-value]


def test_each_change_sits_on_the_learners_words_with_its_type() -> None:
    text = "Yesterday I go to the shop and buyed a apple."
    found = issues(text, "Yesterday I went to the shop and bought an apple.")
    assert [(text[i["start"] : i["end"]], i["suggestion"], i["label"]) for i in found] == [  # type: ignore[misc]
        ("go", "went", "Verb tense"),
        ("buyed", "bought", "Verb form"),
        ("a", "an", "Article or determiner"),
    ]
    assert {i["category"] for i in found} == {"GRAMMAR"}


def test_each_fix_is_found_in_the_corrected_text() -> None:
    corrected = "Yesterday I went to the shop and bought an apple."
    found = check_writing("Yesterday I go to the shop and buyed a apple.", Fixed(corrected))["issues"]
    assert [corrected[i["fixStart"] : i["fixEnd"]] for i in found] == ["went", "bought", "an"]  # type: ignore[index, misc]
    taken = issues("It help me for find a job.", "It helps me find a job.")
    out = next(i for i in taken if i["original"] == "for")
    assert out["fixStart"] == out["fixEnd"]  # nothing to show where words were taken out
    unsure = issues("The shopkeper was nice.", "The shopkeper was nice.")
    assert (unsure[0]["fixStart"], unsure[0]["fixEnd"]) == (None, None)


def test_words_added_or_taken_away_are_named_by_what_they_are() -> None:
    found = issues(
        "She is good teacher and it help me for find job.", "She is a good teacher and it helps me find a job."
    )
    labels = [(i["original"], i["suggestion"], i["label"]) for i in found]
    assert ("", "a", "Missing article") in labels
    assert ("for", "", "Extra preposition") in labels
    assert ("help", "helps", "Subject-verb agreement") in labels
    missing = next(i for i in found if i["label"] == "Missing article")
    assert missing["start"] == missing["end"]  # a point where the word should go


def test_word_choice_spelling_and_punctuation_have_their_own_categories() -> None:
    found = issues("I make a photo of english people", "I take a photo of English people.")
    cats = {i["original"]: i["category"] for i in found}
    assert cats["make"] == "WORD_CHOICE"
    assert cats["english"] == "SPELLING"
    assert "PUNCTUATION" in cats.values()


def test_the_models_reason_is_used_when_it_matches_otherwise_a_general_one() -> None:
    found = issues("He go home.", "He goes home.", [Note("go", "goes", "With he, she or it, add -s.")])
    assert found[0]["explanation"] == "With he, she or it, add -s."
    found = issues("He go home.", "He goes home.")
    assert "agree" in str(found[0]["explanation"])


def test_a_reason_is_matched_on_whole_words() -> None:
    found = issues(
        "It is very good idea to learn many thing.",
        "It is a very good idea to learn many things.",
        [Note("many thing", "many things", "After 'many', use a plural noun.")],
    )
    reasons = {(i["original"], i["suggestion"]): i["explanation"] for i in found}
    assert reasons[("thing", "things")] == "After 'many', use a plural noun."
    assert "article" in str(reasons[("", "a")])  # not the plural reason: "a" isn't a word in "many things"


def test_unknown_words_are_flagged_even_when_the_model_misses_them() -> None:
    found = issues("The shopkeper was nice to Anna.", "The shopkeper was nice to Anna.")
    assert [(i["original"], i["label"], i["suggestion"]) for i in found] == [("shopkeper", "Check the spelling", "")]


def test_a_correct_text_has_no_issues_and_spaces_are_tidied() -> None:
    result = check_writing("  She   is a teacher. ", Fixed("She is a teacher."))
    assert result == {
        "original": "She is a teacher.",
        "corrected": "She is a teacher.",
        "isCorrect": True,
        "issues": [],
    }


def test_positions_count_characters_not_bytes() -> None:
    text = "The café was close and I go there."
    found = issues(text, "The café was close, and I went there.")
    go = next(i for i in found if i["suggestion"] == "went")
    assert text[go["start"] : go["end"]] == "go"  # type: ignore[misc]


def test_up_to_300_words_can_be_checked_and_empty_text_cant() -> None:
    long_text = " ".join(["word"] * MAX_WORDS)
    assert check_writing(long_text, Fixed(long_text))["original"] == long_text
    with pytest.raises(TooLong):
        check_writing(long_text + " more", Fixed(""))
    with pytest.raises(ValueError):
        check_writing("   ", Fixed(""))


def test_the_review_judges_an_answer_and_free_writing_gets_only_a_comment() -> None:
    fixed = Fixed("")
    assert review_writing("I like summer.", fixed, "  Why do you like   it? ") == {
        "comment": "Nice work!",
        "relevance": {"verdict": "PARTLY", "feedback": "Say why, too."},
    }
    assert review_writing("I like summer.", fixed) == {"comment": "Nice work!", "relevance": None}
    assert fixed.asked == [("review", "Why do you like it?"), ("review", None)]


def test_rewrites_come_for_one_paragraph() -> None:
    assert rewrite_writing("I like summer.", Fixed(""), "Why?") == {
        "natural": {"text": "Natural one.", "note": "n"},
        "academic": {"text": "Academic one.", "note": "a"},
    }


def test_hints_are_cleaned_and_need_ideas() -> None:
    hints = _hints_from(
        {
            "ideas": [" A? ", "", "B?", "C?", "D?"],
            "words": [{"text": " get up ", "translation": "thức dậy"}, {"text": "", "translation": "x"}, "odd"],
            "structures": [
                {
                    "pattern": "Not only ... but also ...",
                    "example": "It is not only fun but also useful.",
                    "translation": "t",
                },
                {"pattern": "", "example": "No pattern.", "translation": ""},
            ],
            "starter": {"text": " I think... ", "translation": "Tôi nghĩ..."},
        }
    )
    assert hints.ideas == ["A?", "B?", "C?"]
    assert hints.words == [Translated("get up", "thức dậy")]
    assert hints.structures == [Structure("Not only ... but also ...", "It is not only fun but also useful.", "t")]
    assert hints.starter == Translated("I think...", "Tôi nghĩ...")
    with pytest.raises(CorrectorError):
        _hints_from({"ideas": [], "words": [], "structures": [], "starter": {}})


def test_the_fake_knows_its_mistakes_questions_and_topics() -> None:
    fake = FakeCorrector()
    result = check_writing("Yesterday I go to the shop and buyed a apple.", fake)
    assert result["corrected"] == "Yesterday I went to the shop and bought an apple."
    assert fake.question("A2") == "What do you usually eat for breakfast?"
    assert fake.question("A2") == "What did you do last weekend?"
    on = review_writing("I usually eat bread for breakfast.", fake, "What do you usually eat for breakfast?")
    off = review_writing("My cat is black.", fake, "What do you usually eat for breakfast?")
    assert on == {
        "comment": "Excellent work!",
        "relevance": {"verdict": "YES", "feedback": "You answer the question clearly."},
    }
    assert off["relevance"] == {"verdict": "NO", "feedback": "Your answer is about something else."}
    assert rewrite_writing("I buyed it.", fake)["academic"] == {
        "text": "I bought it, as noted.",
        "note": "Academic writing is formal and precise.",
    }
    assert fake.hints("Why?", "B1", "fr").words[0] == Translated("usually", "[FR] usually")


def test_correcting_uses_its_own_model_and_the_rest_keep_the_main_one() -> None:
    """ADR 0041: /check asks Qwen3-4B; the review, rewrites, questions and hints ask the main model (Qwen3-14B)."""
    asked: list[tuple[str, str]] = []

    def reply(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        asked.append((request.url.host, body["model"]))
        schema = body["response_format"]["json_schema"]["schema"]
        answer = (
            {"corrected": "She goes home.", "changes": []}
            if "corrected" in schema.get("properties", {})
            else {"comment": "Good.", "answers": "YES", "feedback": "Fine."}
        )
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(answer)}}]})

    transport = httpx.MockTransport(reply)
    main = LanguageModel("http://big.test/v1", "qwen3-14b", 5, transport=transport)
    small = LanguageModel("http://small.test/v1", "qwen3-4b-2507", 5, transport=transport)
    corrector = LlmCorrector(main, correct_model=small)
    check_writing("She go home.", corrector)
    review_writing("She goes home.", corrector, "Where does she go?")
    assert asked == [("small.test", "qwen3-4b-2507"), ("big.test", "qwen3-14b")]

    # Settings: the correcting model is used when its address is set, the main one otherwise.
    both = make_corrector(
        WritingSettings(llm_base_url="http://big.test/v1", correct_llm_base_url="http://small.test/v1")
    )
    assert isinstance(both, LlmCorrector)
    assert both._correct_model is not both._model
    alone = make_corrector(WritingSettings(llm_base_url="http://big.test/v1", correct_llm_base_url=""))
    assert isinstance(alone, LlmCorrector)
    assert alone._correct_model is alone._model


def test_no_model_means_no_corrector_and_fake_is_used_when_asked() -> None:
    assert make_corrector(WritingSettings(llm_base_url=None)) is None
    assert isinstance(make_corrector(WritingSettings(writing_provider="fake")), FakeCorrector)


class Broken:
    def correct(self, text: str) -> Correction:
        raise CorrectorError("ConnectError")

    def review(self, text: str, question: str | None) -> Review:
        raise CorrectorError("ConnectError")

    def rewrite(self, text: str, question: str | None) -> Rewrites:
        raise CorrectorError("ConnectError")

    def question(self, level: str, topic: str | None = None, avoid: Sequence[str] = ()) -> str:
        raise CorrectorError("ConnectError")

    def hints(self, question: str, level: str, language: str) -> Hints:
        raise CorrectorError("ConnectError")

    def samples(self, question: str, level: str) -> Rewrites:
        raise CorrectorError("ConnectError")


@pytest.fixture
def serve() -> Iterator[Callable[[Corrector | None], str]]:
    servers: list[ThreadingHTTPServer] = []

    def start(corrector: Corrector | None) -> str:
        server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(corrector, logging.getLogger("test")))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        servers.append(server)
        return f"http://127.0.0.1:{server.server_address[1]}"

    yield start
    for s in servers:
        s.shutdown()


def post(url: str, path: str, body: object) -> tuple[int, dict[str, object]]:
    req = urllib.request.Request(url + path, data=json.dumps(body).encode(), method="POST")  # noqa: S310
    try:
        with urllib.request.urlopen(req, timeout=30) as res:  # noqa: S310
            return res.status, json.loads(res.read())
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read())


def test_the_service_answers_each_job_and_says_why_it_cant(serve: Callable[[Corrector | None], str]) -> None:
    url = serve(FakeCorrector())
    status, body = post(url, "/check", {"text": "I make a photo."})
    assert status == 200 and body["corrected"] == "I take a photo."
    status, body = post(url, "/review", {"text": "I like summer.", "question": "What is your favourite season?"})
    assert status == 200 and body["relevance"] == {"verdict": "NO", "feedback": "Your answer is about something else."}
    status, body = post(url, "/rewrite", {"text": "I like summer."})
    assert status == 200 and body["natural"] == {
        "text": "I like summer, you know.",
        "note": "Everyday speech adds small friendly phrases.",
    }
    assert post(url, "/question", {"level": "B2"}) == (
        200,
        {"question": "Is it better to live in a city or in the country? Why?"},
    )
    status, body = post(url, "/hints", {"question": "Why?", "level": "B1", "language": "de"})
    assert status == 200 and body["starter"] == {"text": "I usually...", "translation": "[DE] I usually..."}
    assert len(body["structures"]) == 2  # type: ignore[arg-type]

    assert post(url, "/check", {"nope": 1}) == (400, {"error": "invalid"})
    assert post(url, "/check", {"text": "word " * (MAX_WORDS + 1)}) == (400, {"error": "too_long"})
    assert post(url, "/question", {"level": "Z9"}) == (400, {"error": "invalid"})
    assert post(url, "/hints", {"question": "", "level": "B1"}) == (400, {"error": "invalid"})
    assert post(url, "/hints", {"question": "Why?", "level": "B1", "language": "xx"}) == (400, {"error": "invalid"})
    broken = serve(Broken())
    for path, body in [
        ("/check", {"text": "Hi."}),
        ("/review", {"text": "Hi."}),
        ("/hints", {"question": "Why?", "level": "B1"}),
    ]:
        assert post(broken, path, body) == (503, {"error": "unavailable"})
    assert post(serve(None), "/check", {"text": "Hi there."}) == (503, {"error": "unavailable"})
    with urllib.request.urlopen(url + "/health", timeout=5) as res:  # noqa: S310
        assert json.loads(res.read())["status"] == "ok"
