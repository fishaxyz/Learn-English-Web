"""The Writing check (ADR 0026): positions, labels and reasons from ERRANT; the fake corrector; the HTTP service."""

import json
import logging
import threading
import urllib.error
import urllib.request
from collections.abc import Iterator
from http.server import ThreadingHTTPServer

import pytest

from content_engine.writing.check import MAX_ANSWER_WORDS, MAX_WORDS, TooLong, check_writing
from content_engine.writing.correctors import (
    Correction,
    CorrectorError,
    FakeCorrector,
    Hints,
    Note,
    Relevance,
    Rewrite,
    _hints_from,
)
from content_engine.writing.server import WritingSettings, make_corrector, make_handler


class Fixed:
    """A corrector that answers what it's told."""

    def __init__(self, corrected: str, notes: list[Note] | None = None) -> None:
        self.answer = Correction(
            corrected,
            notes or [],
            Rewrite("Natural one.", "n"),
            Rewrite("Academic one.", "a"),
            Relevance("PARTLY", "Say why, too."),
        )
        self.asked: list[str | None] = []

    def correct(self, text: str, question: str | None = None) -> Correction:
        self.asked.append(question)
        return self.answer

    def question(self, level: str) -> str:
        return f"A {level} question?"

    def hints(self, question: str, level: str) -> Hints:
        return Hints(["Idea?"], ["word"], "I...")


def issues(sentence: str, corrected: str, notes: list[Note] | None = None) -> list[dict[str, object]]:
    result = check_writing(sentence, Fixed(corrected, notes))
    return result["issues"]  # type: ignore[return-value]


def test_each_change_sits_on_the_learners_words_with_its_type() -> None:
    sentence = "Yesterday I go to the shop and buyed a apple."
    found = issues(sentence, "Yesterday I went to the shop and bought an apple.")
    assert [(sentence[i["start"] : i["end"]], i["suggestion"], i["label"]) for i in found] == [  # type: ignore[misc]
        ("go", "went", "Verb tense"),
        ("buyed", "bought", "Verb form"),
        ("a", "an", "Article or determiner"),
    ]
    assert {i["category"] for i in found} == {"GRAMMAR"}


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
    found = issues(
        "He go home.",
        "He goes home.",
        [Note("go", "goes", "With he, she or it, add -s.")],
    )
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


def test_a_correct_sentence_has_no_issues_and_still_gets_both_versions() -> None:
    result = check_writing("  She   is a teacher. ", Fixed("She is a teacher."))
    assert result["original"] == "She is a teacher."
    assert result["isCorrect"] is True
    assert result["natural"] == {"text": "Natural one.", "note": "n"}
    assert result["academic"] == {"text": "Academic one.", "note": "a"}
    assert result["comment"] == ""


def test_positions_count_characters_not_bytes() -> None:
    sentence = "The café was close and I go there."
    found = issues(sentence, "The café was close, and I went there.")
    go = next(i for i in found if i["suggestion"] == "went")
    assert sentence[go["start"] : go["end"]] == "go"  # type: ignore[misc]


def test_empty_and_too_long_sentences_are_refused() -> None:
    with pytest.raises(ValueError):
        check_writing("   ", Fixed(""))
    with pytest.raises(TooLong):
        check_writing(" ".join(["word"] * (MAX_WORDS + 1)), Fixed(""))


def test_the_fake_corrector_knows_its_mistakes() -> None:
    result = check_writing("Yesterday I go to the shop and buyed a apple.", FakeCorrector())
    assert result["corrected"] == "Yesterday I went to the shop and bought an apple."
    assert result["comment"] == "Good try! Check your verbs."
    assert next(i["explanation"] for i in result["issues"]) == "Use the past tense for finished actions."  # type: ignore[index]
    assert str(result["academic"]).endswith("as noted.', 'note': 'Academic writing is formal and precise.'}")


def test_an_answer_is_checked_against_its_question_and_may_be_longer() -> None:
    fixed = Fixed("I like summer because it is warm. I swim a lot.")
    answer = "I like summer because it is warm. I swim a lot."
    result = check_writing(answer, fixed, "  What is your favourite season,   and why? ")
    assert fixed.asked == ["What is your favourite season, and why?"]
    assert result["question"] == "What is your favourite season, and why?"
    assert result["relevance"] == {"verdict": "PARTLY", "feedback": "Say why, too."}
    long_answer = " ".join(["word"] * MAX_ANSWER_WORDS)
    assert check_writing(long_answer, Fixed(long_answer), "Why?")["original"] == long_answer
    with pytest.raises(TooLong):
        check_writing(long_answer + " more", Fixed(""), "Why?")
    with pytest.raises(TooLong):
        check_writing(" ".join(["word"] * (MAX_WORDS + 1)), Fixed(""))  # free writing stays one sentence


def test_free_writing_has_no_question_and_no_verdict() -> None:
    fixed = Fixed("She is a teacher.")
    result = check_writing("She is a teacher.", fixed)
    assert fixed.asked == [None]
    assert result["question"] is None and result["relevance"] is None


def test_the_fake_asks_questions_by_level_and_judges_the_topic() -> None:
    fake = FakeCorrector()
    assert fake.question("A2") == "What do you usually eat for breakfast?"
    assert fake.question("A2") == "What did you do last weekend?"
    on = check_writing("I usually eat bread for breakfast.", fake, "What do you usually eat for breakfast?")
    off = check_writing("My cat is black.", fake, "What do you usually eat for breakfast?")
    assert on["relevance"] == {"verdict": "YES", "feedback": "You answer the question clearly."}
    assert off["relevance"] == {"verdict": "NO", "feedback": "Your answer is about something else."}


def test_hints_are_cleaned_and_need_ideas() -> None:
    hints = _hints_from({"ideas": [" A? ", "", "B?", "C?", "D?"], "words": ["x"] * 9, "starter": " I think... "})
    assert hints == Hints(["A?", "B?", "C?"], ["x"] * 6, "I think...")
    with pytest.raises(CorrectorError):
        _hints_from({"ideas": [], "words": [], "starter": ""})


def test_no_model_means_no_corrector_and_fake_is_used_when_asked() -> None:
    assert make_corrector(WritingSettings(llm_base_url=None)) is None
    assert isinstance(make_corrector(WritingSettings(writing_provider="fake")), FakeCorrector)


class Broken:
    def correct(self, text: str, question: str | None = None) -> Correction:
        raise CorrectorError("ConnectError")

    def question(self, level: str) -> str:
        raise CorrectorError("ConnectError")

    def hints(self, question: str, level: str) -> Hints:
        raise CorrectorError("ConnectError")


@pytest.fixture
def serve() -> Iterator[object]:
    servers: list[ThreadingHTTPServer] = []

    def start(corrector: object) -> str:
        server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(corrector, logging.getLogger("test")))  # type: ignore[arg-type]
        threading.Thread(target=server.serve_forever, daemon=True).start()
        servers.append(server)
        return f"http://127.0.0.1:{server.server_address[1]}"

    yield start
    for s in servers:
        s.shutdown()


def post(url: str, body: object, path: str = "/check") -> tuple[int, dict[str, object]]:
    req = urllib.request.Request(url + path, data=json.dumps(body).encode(), method="POST")  # noqa: S310
    try:
        with urllib.request.urlopen(req, timeout=30) as res:  # noqa: S310
            return res.status, json.loads(res.read())
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read())


def test_the_service_checks_and_says_why_it_cant(serve) -> None:  # type: ignore[no-untyped-def]
    url = serve(FakeCorrector())
    status, body = post(url, {"text": "I make a photo."})
    assert status == 200 and body["corrected"] == "I take a photo."
    assert post(url, {"nope": 1}) == (400, {"error": "invalid"})
    assert post(url, {"text": "word " * 60}) == (400, {"error": "too_long"})
    assert post(serve(Broken()), {"text": "Hi there."}) == (503, {"error": "unavailable"})
    assert post(serve(None), {"text": "Hi there."}) == (503, {"error": "unavailable"})
    assert post(url, {"level": "B2"}, "/question") == (
        200,
        {"question": "Is it better to live in a city or in the country? Why?"},
    )
    assert post(url, {"level": "Z9"}, "/question") == (400, {"error": "invalid"})
    assert post(serve(Broken()), {"level": "B1"}, "/question") == (503, {"error": "unavailable"})
    status, body = post(url, {"question": "Why?", "level": "B1"}, "/hints")
    assert status == 200 and body["starter"] == "I usually..." and len(body["ideas"]) == 3  # type: ignore[arg-type]
    assert post(url, {"question": "", "level": "B1"}, "/hints") == (400, {"error": "invalid"})
    assert post(serve(Broken()), {"question": "Why?", "level": "B1"}, "/hints") == (503, {"error": "unavailable"})
    status, body = post(url, {"text": "I like summer.", "question": "What is your favourite season, and why?"})
    assert status == 200 and body["relevance"] == {"verdict": "NO", "feedback": "Your answer is about something else."}
    with urllib.request.urlopen(url + "/health", timeout=5) as res:  # noqa: S310
        assert json.loads(res.read())["status"] == "ok"
