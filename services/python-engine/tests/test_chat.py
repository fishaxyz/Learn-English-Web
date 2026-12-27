"""Chatting (ADR 0046): the friend's reply, the learner message's correction (real errors only), and the route."""

from collections.abc import Sequence

import pytest

from content_engine.writing.chat import (
    ChatError,
    FakeChatFriend,
    LlmChatFriend,
    Message,
    apply_fixes,
    casual_correction,
    chat_turn,
    tidy_reply,
    valid_history,
)
from content_engine.writing.check import check_writing
from content_engine.writing.correctors import FakeCorrector
from content_engine.writing.server import BadRequest, chat


def test_the_friend_opens_the_chat_and_a_correct_message_gets_no_correction() -> None:
    opened = chat_turn(FakeChatFriend(), FakeCorrector(), "B1", "travel", [], None)
    assert str(opened["reply"]).startswith("Hi! I'm Sam")
    assert opened["correction"] is None
    history = [Message("friend", str(opened["reply"]))]
    turn = chat_turn(FakeChatFriend(), FakeCorrector(), "B1", "travel", history, "I went to Spain last summer.")
    assert turn["reply"] == "That's interesting! Tell me more. (2 messages, B1)"
    assert turn["correction"] is None


def test_a_message_with_errors_gets_its_real_errors_marked_and_casual_style_is_kept() -> None:
    turn = chat_turn(
        FakeChatFriend(), FakeCorrector(), "A2", "daily-life", [], "i go to the park yesterday with a old friend"
    )
    correction = turn["correction"]
    assert isinstance(correction, dict)
    assert [(i["original"], i["suggestion"]) for i in correction["issues"]] == [("go", "went"), ("a", "an")]
    # The lower-case "i" and the missing full stop are casual chat style: left as the learner wrote them.
    assert correction["corrected"] == "i went to the park yesterday with an old friend"
    assert turn["reply"]  # the friend still answers what they meant


def test_casual_fixes_alone_are_no_correction() -> None:
    result: dict[str, object] = {
        "original": "i like it",
        "issues": [
            {"start": 0, "end": 1, "original": "i", "suggestion": "I", "category": "SPELLING",
             "label": "Capital letters and spacing"},
            {"start": 9, "end": 9, "original": "", "suggestion": ".", "category": "PUNCTUATION",
             "label": "Missing punctuation"},
        ],
    }  # fmt: skip
    assert casual_correction(result) is None


def test_fixes_are_made_on_the_learners_own_words() -> None:
    issues = [
        {"start": 2, "end": 2, "suggestion": "am", "label": "Missing helping verb"},
        {"start": 2, "end": 6, "suggestion": "going", "label": "Verb form"},
        {"start": 12, "end": 16, "suggestion": "", "label": "Check the spelling"},
    ]
    assert apply_fixes("I goin home tmrw", issues) == "I am going home tmrw"
    assert apply_fixes("Thank you", [{"start": 9, "end": 9, "suggestion": "so much", "label": "x"}]) == (
        "Thank you so much"
    )


def test_the_writing_check_places_the_fixes_the_chat_keeps() -> None:
    checked = check_writing("Yesterday I go home", FakeCorrector())
    kept = casual_correction(checked)
    assert kept is not None and kept["corrected"] == "Yesterday I went home"


def test_the_models_reply_is_tidied() -> None:
    assert tidy_reply('Sam: "Oh nice! **Where** did you go?"') == "Oh nice! Where did you go?"
    assert len(tidy_reply("Hello there. " * 100)) <= 600


class _Model:
    def __init__(self, answer: str | Exception) -> None:
        self.answer, self.prompts = answer, []  # type: ignore[var-annotated]

    def text(self, system: str, prompt: str, max_tokens: int, temperature: float = 0.2) -> str:
        self.prompts.append(prompt)
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer


def test_the_llm_friend_gets_the_level_topic_and_chat() -> None:
    from content_engine.vocab.llm import LanguageModelError

    model = _Model("Cool! What did you eat there?")
    friend = LlmChatFriend(model)  # type: ignore[arg-type]
    history: Sequence[Message] = [Message("friend", "Hi! Where did you go?"), Message("learner", "I go to Hanoi.")]
    assert friend.reply("A2", "food", history) == "Cool! What did you eat there?"
    assert "A2 level" in model.prompts[0] and "food" in model.prompts[0]
    assert "Learner: I go to Hanoi." in model.prompts[0] and "Sam: Hi! Where did you go?" in model.prompts[0]
    with pytest.raises(ChatError):
        LlmChatFriend(_Model(LanguageModelError("down"))).reply("A2", "food", history)  # type: ignore[arg-type]
    with pytest.raises(ChatError):
        LlmChatFriend(_Model("  ")).reply("A2", "food", [])  # type: ignore[arg-type]


def test_the_route_checks_what_it_gets() -> None:
    body: dict[str, object] = {"level": "C2", "topic": "anything", "history": [], "message": "hello"}
    assert chat(FakeChatFriend(), FakeCorrector(), body)["reply"]
    with pytest.raises(ValueError):
        chat(FakeChatFriend(), FakeCorrector(), {**body, "level": "D1"})
    with pytest.raises(ValueError):
        chat(FakeChatFriend(), FakeCorrector(), {**body, "topic": "politics"})
    with pytest.raises(ValueError):
        chat(FakeChatFriend(), FakeCorrector(), {**body, "message": "word " * 61})
    with pytest.raises(ValueError):
        chat(FakeChatFriend(), FakeCorrector(), {**body, "message": "   "})
    with pytest.raises(BadRequest):
        chat(FakeChatFriend(), FakeCorrector(), {**body, "message": 3})
    with pytest.raises(ValueError):
        valid_history([{"role": "teacher", "text": "x"}])
    with pytest.raises(ValueError):
        valid_history([{"role": "learner", "text": "x"}] * 11)
