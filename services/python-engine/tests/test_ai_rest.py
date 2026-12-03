"""Rests for the local AI (ADR 0028): bursts of AI jobs with cool-downs between them, other jobs meanwhile."""

import logging
from typing import Any

from content_engine.jobs import AI_TYPES, JobRunner
from content_engine.tts.providers import SilentFake

LOG = logging.getLogger("t")


class Queue:
    """A job queue behind a fake API: hands out the first waiting job of the types asked for."""

    def __init__(self, types: list[str]) -> None:
        self.waiting: list[dict[str, Any]] = [
            {
                "id": f"job-{n}",
                "type": t,
                "claimToken": f"token-{n}",
                "attempt": 1,
                "payload": {"questionId": "q", "question": "Why?", "level": "B1"},
            }
            for n, t in enumerate(types)
        ]
        self.claimed: list[str] = []
        self.asked: list[list[str]] = []
        self.rests: list[str | None] = []

    def execute(self, query: str, variables: dict[str, Any] | None = None) -> dict[str, Any]:
        name = query.split()[1].split("(")[0]
        variables = variables or {}
        if name == "Claim":
            self.asked.append(variables["types"])
            job = next((j for j in self.waiting if j["type"] in variables["types"]), None)
            if job:
                self.waiting.remove(job)
                self.claimed.append(job["type"])
            return {"claimJob": job}
        if name == "Resting":
            self.rests.append(variables["until"])
        return {name.lower(): True}


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def runner(queue: Queue, clock: Clock, chunk: int = 2, rest: float = 300) -> JobRunner:
    return JobRunner(
        queue, SilentFake(), LOG, fake_translations=True, ai_chunk=chunk, ai_rest_seconds=rest, clock=clock, wall=clock
    )


def drain(r: JobRunner) -> int:
    n = 0
    while r.run_next():
        n += 1
    return n


def test_after_a_burst_of_ai_jobs_it_rests_and_still_does_other_jobs() -> None:
    queue = Queue(["writing.samples"] * 5 + ["dictionary.words"])
    clock = Clock()
    r = runner(queue, clock)
    assert drain(r) == 3  # two AI jobs, then (resting) the non-AI one
    assert queue.claimed == ["writing.samples", "writing.samples", "dictionary.words"]
    assert r.resting
    assert queue.rests == ["1970-01-01T00:21:40+00:00"]  # carries on 300 s after 1000 s
    assert not any(t in AI_TYPES for t in queue.asked[-1])

    # Still resting a minute later; it says so again (the API may have restarted).
    clock.now += 60
    assert drain(r) == 0
    assert len(queue.rests) == 2

    # Rest over: it says it's back, and the next burst starts.
    clock.now += 240
    assert drain(r) == 2
    assert queue.rests[2] is None
    assert queue.claimed[-2:] == ["writing.samples", "writing.samples"]
    assert r.resting


def test_a_quiet_queue_starts_the_count_again() -> None:
    queue = Queue(["writing.hints"])
    clock = Clock()
    r = runner(queue, clock)
    assert drain(r) == 1
    queue.waiting = Queue(["writing.hints"]).waiting  # a new request after the queue was empty
    assert drain(r) == 1
    assert not r.resting  # one, then one: never two in a row
    assert queue.rests == []


def test_no_rests_when_turned_off() -> None:
    queue = Queue(["writing.samples"] * 6)
    r = runner(queue, Clock(), chunk=0)
    assert drain(r) == 6
    assert queue.rests == []
