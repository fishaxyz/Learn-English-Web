"""
Numbered lines (ADR 0039): the language model answers the chunk jobs in plain text, one numbered line per chunk
("1. Đèn đường"), and this turns those lines into what the jobs return. Small models (Qwen3-4B-Instruct) answer plain
lines reliably, but copy the English or answer nothing when forced into a nested JSON shape; plain lines work for
the larger model too. What reaches the API, and what's stored, is the same JSON as before.
"""

import re

# "1. text", "1) text", "1: text" or "1 - text"; a line that starts otherwise is ignored (a heading, a remark).
LINE = re.compile(r"^\s*(\d{1,3})\s*[.):\-]\s?(.*)$")
# Wrappers models sometimes add around an answer: markdown bold, quotes.
WRAP = "*\"'`\u201c\u201d\u2018\u2019 "
NONE = {"", "-", "\u2014", "\u2013", "none", "(none)", "n/a"}  # \u2014 and \u2013: dashes


def numbered(answer: str, count: int) -> dict[int, str]:
    """The text of each numbered line from 1 to `count`, first one wins; "none" or a dash is an empty answer."""
    out: dict[int, str] = {}
    for line in answer.splitlines():
        m = LINE.match(line)
        if not m:
            continue
        k = int(m.group(1))
        if not 1 <= k <= count or k in out:
            continue
        text = " ".join(m.group(2).split()).strip(WRAP)
        out[k] = "" if text.lower() in NONE else text
    return out


def _words(text: str) -> list[str]:
    return re.findall(r"\w+", text.lower())


def same_words(a: str, b: str) -> bool:
    """The same words, ignoring case and punctuation: an answer that just repeats the English."""
    return _words(a) == _words(b)


def answer_format(count: int, what: str) -> str:
    """How to answer: one line per chunk number, nothing else."""
    lines = "\n".join(f"{k}. <{what}>" for k in range(1, min(count, 3) + 1))
    more = "\n..." if count > 3 else ""
    return f"Answer with exactly {count} lines, one per chunk, in this form, and nothing else:\n{lines}{more}"
