"""The writing bank's background work (ADR 0027): questions, hints and sample answers drafted ahead of time.

The worker runs these for an admin; everything comes back as drafts the admin checks and approves in the dashboard.
"""

import re
from collections.abc import Callable, Sequence

from .correctors import Corrector
from .server import _hints_result


def _same(question: str) -> str:
    """How the API compares questions: lower case, single spaces, no end punctuation."""
    return re.sub(r"[\s?.!]+$", "", " ".join(question.split()).lower())


def make_questions(
    corrector: Corrector,
    level: str,
    count: int,
    topic: str | None,
    avoid: Sequence[str],
    keep_alive: Callable[[], None] = lambda: None,
) -> list[str]:
    """Up to `count` new questions, none the same as each other or as one the bank has (`avoid`)."""
    seen = [*avoid]
    taken = {_same(q) for q in avoid}
    made: list[str] = []
    # A model that keeps repeating itself gets a few more tries, not an endless loop.
    for n in range(count * 2):
        if len(made) == count:
            break
        if n:
            keep_alive()  # the model is slow on a CPU: keep the job claimed between questions
        question = corrector.question(level, topic, seen)
        # An exact repeat: ask again. Rewordings are kept: the API flags them for the admin to judge (ADR 0027).
        if _same(question) in taken:
            continue
        taken.add(_same(question))
        seen.append(question)
        made.append(question)
    return made


def make_hints(corrector: Corrector, question: str, level: str, language: str) -> dict[str, object]:
    return _hints_result(corrector.hints(question, level, language))


def make_samples(corrector: Corrector, question: str, level: str) -> dict[str, object]:
    samples = corrector.samples(question, level)
    return {
        "natural": {"text": samples.natural.text, "note": samples.natural.note},
        "academic": {"text": samples.academic.text, "note": samples.academic.note},
    }
