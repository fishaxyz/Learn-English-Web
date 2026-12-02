"""The Writing check's own small HTTP service (ADR 0026), reachable only inside Docker, called only by the API.

POST /check {"text": "...", "question": "..." (optional)} → the check (see check.py).
POST /question {"level": "B1"} → {"question": "..."}, a new question to answer.
POST /hints {"question": "...", "level": "B1"} → {"ideas": [...], "words": [...], "starter": "..."}.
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
from ..vocab.llm import LanguageModel
from .check import MAX_QUESTION_CHARS, TooLong, _annotator, check_writing
from .correctors import LEVELS, Corrector, CorrectorError, FakeCorrector, LlmCorrector

MAX_BODY = 4096


class WritingSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file=None, extra="ignore", frozen=True)

    # "llm": the local language model; "fake": fixed corrections (browser tests). Unset: the model when there is one.
    writing_provider: Literal["llm", "fake"] | None = None
    llm_base_url: HttpUrl | None = None
    llm_model: str = "qwen3-14b"
    writing_timeout_seconds: float = Field(default=110.0, gt=0, le=600)
    writing_port: int = Field(default=8500, gt=0, lt=65536)
    log_level: Literal["debug", "info", "warn", "error"] = "info"

    @field_validator("writing_provider", "llm_base_url", mode="before")
    @classmethod
    def _unset_when_empty(cls, value: object) -> object:
        return None if value == "" else value


def make_corrector(settings: WritingSettings) -> Corrector | None:
    """The corrector to use, or None when there's none (every check then answers "unavailable")."""
    if settings.writing_provider == "fake":
        return FakeCorrector()
    if settings.llm_base_url is None:
        return None
    return LlmCorrector(LanguageModel(str(settings.llm_base_url), settings.llm_model, settings.writing_timeout_seconds))


def make_handler(corrector: Corrector | None, log: logging.Logger) -> type[BaseHTTPRequestHandler]:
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
            if self.path not in ("/check", "/question", "/hints"):
                self._send(404, {"error": "not_found"})
                return
            body = self._body()
            if body is None:
                self._send(400, {"error": "invalid"})
                return
            if corrector is None:
                self._send(503, {"error": "unavailable"})
                return
            started = time.monotonic()
            if self.path == "/question":
                level = body.get("level")
                if level not in LEVELS:
                    self._send(400, {"error": "invalid"})
                    return
                try:
                    asked = corrector.question(str(level))
                except CorrectorError as error:
                    log.warning("question failed", extra={"reason": str(error), "ms": _ms(started)})
                    self._send(503, {"error": "unavailable"})
                    return
                log.info("asked", extra={"ms": _ms(started), "level": level})
                self._send(200, {"question": asked})
                return
            if self.path == "/hints":
                self._hints(body, started)
                return
            text, question = body.get("text"), body.get("question")
            if not isinstance(text, str) or not (question is None or isinstance(question, str)):
                self._send(400, {"error": "invalid"})
                return
            try:
                result = check_writing(text, corrector, question)
            except TooLong:
                self._send(400, {"error": "too_long"})
                return
            except ValueError:
                self._send(400, {"error": "invalid"})
                return
            except CorrectorError as error:
                log.warning("check failed", extra={"reason": str(error), "ms": _ms(started)})
                self._send(503, {"error": "unavailable"})
                return
            issues = result["issues"]
            log.info(
                "checked",
                extra={
                    "ms": _ms(started),
                    "issues": len(issues) if isinstance(issues, list) else 0,
                    "answer": question is not None,
                },
            )
            self._send(200, result)

        def _hints(self, body: dict[str, object], started: float) -> None:
            question, level = body.get("question"), body.get("level")
            if not isinstance(question, str) or not question.strip() or len(question) > MAX_QUESTION_CHARS:
                self._send(400, {"error": "invalid"})
                return
            if level not in LEVELS:
                self._send(400, {"error": "invalid"})
                return
            if corrector is None:  # checked before this is called; here for the type checker
                self._send(503, {"error": "unavailable"})
                return
            try:
                hints = corrector.hints(question.strip(), str(level))
            except CorrectorError as error:
                log.warning("hints failed", extra={"reason": str(error), "ms": _ms(started)})
                self._send(503, {"error": "unavailable"})
                return
            log.info("hinted", extra={"ms": _ms(started), "level": level})
            self._send(200, {"ideas": hints.ideas, "words": hints.words, "starter": hints.starter})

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
    server = ThreadingHTTPServer(("0.0.0.0", settings.writing_port), make_handler(corrector, log))  # noqa: S104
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
