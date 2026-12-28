"""The Writing check's own small HTTP service (ADR 0026), reachable only inside Docker, called only by the API.

POST /check {"text"} → one paragraph's mistakes (see check.py).
POST /review {"text", "question"?} → the teacher's comment, and whether an answer answers its question.
POST /rewrite {"text", "question"?} → a paragraph's natural and academic versions.
POST /question {"level"} → {"question"}, a new question to answer.
POST /hints {"question", "level", "language"} → ideas, words, structures and a starter, translated.
POST /speaking-answer {"question", "prompts"?, "level", "part", "ideas"} → a learner's ideas as one finished spoken
  answer at the question's level, with the fixes made to their words and a tip (Qwen3-4B; ADR 0042, update).
POST /chat {"level", "topic", "history", "message"?} → the AI friend's reply and the message's correction, real errors
  only (Qwen3-4B; ADR 0046). No message: the friend opens the chat.
POST /build-prompts {"level", "topic"} → {"prompts": [{"prompt", "answer"}]}: 5 "build a sentence" prompts (ADR 0047).
POST /build-check {"prompt", "sentence"} → the sentence's mistakes, the prompt words it leaves out, and if it's right.
GET /health → {"status": "ok"}.
Nothing is stored, and learners' sentences are never logged: only timings and outcomes.
"""

import contextlib
import json
import logging
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Literal

from pydantic import Field, HttpUrl, ValidationError, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from ..logs import setup_logging
from ..speaking.build import AnswerBuilder, BuildError, FakeAnswerBuilder, LlmAnswerBuilder, clean_ideas
from ..vocab.llm import LanguageModel
from .build_sentence import (
    BuildPromptError,
    FakePromptMaker,
    LlmPromptMaker,
    PromptMaker,
    check_built,
    new_prompts,
)
from .chat import ChatError, ChatFriend, FakeChatFriend, LlmChatFriend, chat_turn, valid_history
from .check import MAX_QUESTION_CHARS, TooLong, _annotator, check_writing, review_writing, rewrite_writing
from .correctors import LANGUAGES, LEVELS, Corrector, CorrectorError, FakeCorrector, Hints, LlmCorrector

MAX_BODY = 16_384


class WritingSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file=None, extra="ignore", frozen=True)

    # "llm": the local language model; "fake": fixed corrections (browser tests). Unset: the model when there is one.
    writing_provider: Literal["llm", "fake"] | None = None
    llm_base_url: HttpUrl | None = None
    llm_model: str = "qwen3-14b"
    # Correcting (/check) has a model of its own (ADR 0041): Qwen3-4B-Instruct-2507 on the second llama-server. Unset:
    # correcting uses the model above too. Everything else (review, rewrites, questions, hints) keeps that one.
    correct_llm_base_url: HttpUrl | None = None
    correct_llm_model: str = "qwen3-4b-2507"
    # A 300-word paragraph can take a few minutes on a CPU.
    writing_timeout_seconds: float = Field(default=290.0, gt=0, le=900)
    writing_port: int = Field(default=8500, gt=0, lt=65536)
    log_level: Literal["debug", "info", "warn", "error"] = "info"

    @field_validator("writing_provider", "llm_base_url", "correct_llm_base_url", mode="before")
    @classmethod
    def _unset_when_empty(cls, value: object) -> object:
        return None if value == "" else value


def make_corrector(settings: WritingSettings) -> Corrector | None:
    """The corrector to use, or None when there's none (every check then answers "unavailable")."""
    if settings.writing_provider == "fake":
        return FakeCorrector()
    if settings.llm_base_url is None:
        return None
    timeout = settings.writing_timeout_seconds
    correcting = (
        LanguageModel(str(settings.correct_llm_base_url), settings.correct_llm_model, timeout)
        if settings.correct_llm_base_url is not None
        else None
    )
    return LlmCorrector(
        LanguageModel(str(settings.llm_base_url), settings.llm_model, timeout), correct_model=correcting
    )


def make_builder(settings: WritingSettings) -> AnswerBuilder | None:
    """Builds speaking answers with Qwen3-4B (the correcting model); the main model only when that one isn't set."""
    if settings.writing_provider == "fake":
        return FakeAnswerBuilder()
    url = settings.correct_llm_base_url or settings.llm_base_url
    if url is None:
        return None
    name = settings.correct_llm_model if settings.correct_llm_base_url is not None else settings.llm_model
    return LlmAnswerBuilder(LanguageModel(str(url), name, settings.writing_timeout_seconds))


def make_friend(settings: WritingSettings) -> ChatFriend | None:
    """The chat friend (ADR 0046) talks with Qwen3-4B (the correcting model); the main model only without that one."""
    if settings.writing_provider == "fake":
        return FakeChatFriend()
    url = settings.correct_llm_base_url or settings.llm_base_url
    if url is None:
        return None
    name = settings.correct_llm_model if settings.correct_llm_base_url is not None else settings.llm_model
    return LlmChatFriend(LanguageModel(str(url), name, settings.writing_timeout_seconds))


def make_prompt_maker(settings: WritingSettings) -> PromptMaker | None:
    """Build-a-sentence prompts (ADR 0047) come from Qwen3-4B (the correcting model); the main model without it."""
    if settings.writing_provider == "fake":
        return FakePromptMaker()
    url = settings.correct_llm_base_url or settings.llm_base_url
    if url is None:
        return None
    name = settings.correct_llm_model if settings.correct_llm_base_url is not None else settings.llm_model
    return LlmPromptMaker(LanguageModel(str(url), name, settings.writing_timeout_seconds))


class BadRequest(ValueError):
    pass


def _str(body: dict[str, object], key: str, required: bool = True) -> str | None:
    value = body.get(key)
    if value is None and not required:
        return None
    if not isinstance(value, str):
        raise BadRequest(key)
    return value


def _hints_result(hints: Hints) -> dict[str, object]:
    return {
        "ideas": hints.ideas,
        "words": [{"text": w.text, "translation": w.translation} for w in hints.words],
        "structures": [
            {"pattern": s.pattern, "example": s.example, "translation": s.translation} for s in hints.structures
        ],
        "starter": {"text": hints.starter.text, "translation": hints.starter.translation},
    }


def answer(corrector: Corrector, path: str, body: dict[str, object]) -> dict[str, object]:
    """One request's result. Raises BadRequest, TooLong, ValueError (empty text) or CorrectorError."""
    if path == "/check":
        return check_writing(_str(body, "text") or "", corrector)
    if path == "/review":
        return review_writing(_str(body, "text") or "", corrector, _str(body, "question", required=False))
    if path == "/rewrite":
        return rewrite_writing(_str(body, "text") or "", corrector, _str(body, "question", required=False))
    level = body.get("level")
    if level not in LEVELS:
        raise BadRequest("level")
    if path == "/question":
        return {"question": corrector.question(str(level))}
    question = (_str(body, "question") or "").strip()
    language = body.get("language", "vi")
    if not question or len(question) > MAX_QUESTION_CHARS or language not in LANGUAGES:
        raise BadRequest("question")
    return _hints_result(corrector.hints(question, str(level), str(language)))


def build_answer(builder: AnswerBuilder, body: dict[str, object]) -> dict[str, object]:
    """/speaking-answer: raises BadRequest or ValueError (bad input) or BuildError."""
    question = (_str(body, "question") or "").strip()
    level, part = body.get("level"), body.get("part")
    prompts, ideas = body.get("prompts", []), body.get("ideas")
    if not question or len(question) > MAX_QUESTION_CHARS or level not in LEVELS or part not in (1, 2, 3):
        raise BadRequest("question")
    if not isinstance(prompts, list) or not all(isinstance(p, str) for p in prompts) or len(prompts) > 5:
        raise BadRequest("prompts")
    if not isinstance(ideas, list) or not all(isinstance(i, str) for i in ideas):
        raise BadRequest("ideas")
    made = builder.build(question, [str(p) for p in prompts], str(level), int(str(part)), clean_ideas(ideas))
    return made.result()


def chat(friend: ChatFriend, corrector: Corrector | None, body: dict[str, object]) -> dict[str, object]:
    """/chat: raises ValueError (bad input) or ChatError."""
    level, topic, message = body.get("level"), body.get("topic"), body.get("message")
    if not isinstance(level, str) or not isinstance(topic, str) or not (message is None or isinstance(message, str)):
        raise BadRequest("chat")
    return chat_turn(friend, corrector, level, topic, valid_history(body.get("history", [])), message)


def build(
    maker: PromptMaker | None, corrector: Corrector | None, path: str, body: dict[str, object]
) -> dict[str, object]:
    """/build-prompts and /build-check: raises ValueError (bad input), BuildPromptError or CorrectorError."""
    if path == "/build-prompts":
        if maker is None:
            raise BuildPromptError("no model")
        level, topic = body.get("level"), body.get("topic")
        if not isinstance(level, str) or not isinstance(topic, str):
            raise BadRequest("level or topic")
        return new_prompts(maker, level, topic)
    if corrector is None:
        raise CorrectorError("no model")
    return check_built(_str(body, "prompt") or "", _str(body, "sentence") or "", corrector)


PATHS = (
    "/check",
    "/review",
    "/rewrite",
    "/question",
    "/hints",
    "/speaking-answer",
    "/chat",
    "/build-prompts",
    "/build-check",
)


def make_handler(
    corrector: Corrector | None,
    log: logging.Logger,
    builder: AnswerBuilder | None = None,
    friend: ChatFriend | None = None,
    maker: PromptMaker | None = None,
) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: object) -> None:  # the default would print request lines
            return

        def _send(self, status: int, body: dict[str, object]) -> None:
            data = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self) -> None:
            if self.path == "/health":
                self._send(200, {"status": "ok", "corrector": corrector is not None})
            else:
                self._send(404, {"error": "not_found"})

        def _body(self) -> dict[str, object] | None:
            length = int(self.headers.get("content-length") or 0)
            if length <= 0 or length > MAX_BODY:
                return None
            try:
                body = json.loads(self.rfile.read(length))
            except ValueError:
                return None
            return body if isinstance(body, dict) else None

        def do_POST(self) -> None:
            if self.path not in PATHS:
                self._send(404, {"error": "not_found"})
                return
            body = self._body()
            if body is None:
                self._send(400, {"error": "invalid"})
                return
            if self.path == "/speaking-answer":
                self._speaking(body)
                return
            if self.path == "/chat":
                self._chat(body)
                return
            if self.path.startswith("/build-"):
                self._build(body)
                return
            if corrector is None:
                self._send(503, {"error": "unavailable"})
                return
            started = time.monotonic()
            try:
                result = answer(corrector, self.path, body)
            except TooLong:
                self._send(400, {"error": "too_long"})
                return
            except ValueError:  # BadRequest, or an empty text
                self._send(400, {"error": "invalid"})
                return
            except CorrectorError as error:
                log.warning("failed", extra={"path": self.path, "reason": str(error), "ms": _ms(started)})
                self._send(503, {"error": "unavailable"})
                return
            log.info("answered", extra={"path": self.path, "ms": _ms(started)})
            self._send(200, result)

        def _speaking(self, body: dict[str, object]) -> None:
            if builder is None:
                self._send(503, {"error": "unavailable"})
                return
            started = time.monotonic()
            try:
                result = build_answer(builder, body)
            except ValueError:
                self._send(400, {"error": "invalid"})
                return
            except BuildError as error:
                log.warning("failed", extra={"path": self.path, "reason": str(error), "ms": _ms(started)})
                self._send(503, {"error": "unavailable"})
                return
            log.info("answered", extra={"path": self.path, "ms": _ms(started)})
            self._send(200, result)

        def _chat(self, body: dict[str, object]) -> None:
            if friend is None:
                self._send(503, {"error": "unavailable"})
                return
            started = time.monotonic()
            try:
                result = chat(friend, corrector, body)
            except ValueError:
                self._send(400, {"error": "invalid"})
                return
            except ChatError as error:
                log.warning("failed", extra={"path": self.path, "reason": str(error), "ms": _ms(started)})
                self._send(503, {"error": "unavailable"})
                return
            log.info("answered", extra={"path": self.path, "ms": _ms(started)})
            self._send(200, result)

        def _build(self, body: dict[str, object]) -> None:
            started = time.monotonic()
            try:
                result = build(maker, corrector, self.path, body)
            except ValueError:
                self._send(400, {"error": "invalid"})
                return
            except (BuildPromptError, CorrectorError) as error:
                log.warning("failed", extra={"path": self.path, "reason": str(error), "ms": _ms(started)})
                self._send(503, {"error": "unavailable"})
                return
            log.info("answered", extra={"path": self.path, "ms": _ms(started)})
            self._send(200, result)

    return Handler


def _ms(started: float) -> int:
    return round((time.monotonic() - started) * 1000)


def main() -> int:
    try:
        settings = WritingSettings()
    except ValidationError as error:
        names = ", ".join(".".join(str(p) for p in e["loc"]).upper() for e in error.errors())
        print(f"Invalid environment: {names}", file=sys.stderr)
        return 1
    log = setup_logging(settings.log_level)
    corrector = make_corrector(settings)
    _annotator()  # load spaCy and ERRANT now, not on the first learner's check
    handler = make_handler(corrector, log, make_builder(settings), make_friend(settings), make_prompt_maker(settings))
    server = ThreadingHTTPServer(("0.0.0.0", settings.writing_port), handler)  # noqa: S104
    log.info("writing check listening", extra={"port": settings.writing_port, "corrector": corrector is not None})
    with contextlib.suppress(KeyboardInterrupt):
        server.serve_forever()
    return 0


def healthcheck() -> int:
    """Docker health check for this service (the worker's own checks its heartbeat file instead)."""
    import urllib.request

    port = WritingSettings().writing_port
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=3) as res:
            return 0 if res.status == 200 else 1
    except OSError:
        return 1


if __name__ == "__main__":
    sys.exit(main())
