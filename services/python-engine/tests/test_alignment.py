import logging
import os
from typing import Any

import pytest
from test_jobs import FakeApi

from content_engine.alignment.aligner import BertAligner, SameWordsAligner, pieces, words
from content_engine.jobs import JobRunner
from content_engine.tts.providers import SilentFake

LOG = logging.getLogger("t")


class Given:
    """A word aligner that answers the pairs it was given."""

    def __init__(self, pairs: set[tuple[int, int]]) -> None:
        self.pairs = pairs

    def align(self, source: list[str], target: list[str]) -> set[tuple[int, int]]:
        return self.pairs


def test_words_keep_code_point_offsets_and_skip_punctuation() -> None:
    # A curly apostrophe (U+2019) inside a word, and a dash (U+2013) that isn't a word.
    assert [(w.text, w.start, w.end) for w in words("Don\u2019t, l'eau \u2013 Trái Đất 30.000!")] == [
        ("Don\u2019t", 0, 5),
        ("l'eau", 7, 12),
        ("Trái", 15, 19),
        ("Đất", 20, 23),
        ("30.000", 24, 30),
    ]


def test_each_chunk_gets_one_continuous_piece_of_the_translation() -> None:
    source = "Street lamps make the night sky brighter."
    translation = "Đèn đường làm cho bầu trời đêm sáng hơn."
    # Street lamps | make | the night sky | brighter → Đèn đường | làm cho | bầu trời đêm | sáng hơn
    pairs = {(0, 0), (1, 1), (2, 2), (2, 3), (4, 6), (5, 4), (5, 5), (6, 7), (6, 8)}
    found = pieces(source, translation, [(0, 12), (13, 17), (18, 31), (32, 40)], Given(pairs))
    assert [p.text for p in found] == ["Đèn đường", "làm cho", "bầu trời đêm", "sáng hơn"]
    assert [(p.target_start, p.target_end) for p in found] == [(0, 9), (10, 17), (18, 30), (31, 39)]
    assert not any(p.unsure for p in found)


def test_worth_a_look_when_nothing_matched_pieces_overlap_or_the_match_is_scattered() -> None:
    source = "Birds sing that loudly."
    translation = "Chim hót rất to vào buổi sáng sớm."
    # "that" matched nothing; "Birds" and "sing" both claim "hót"; "loudly" matches two words far apart.
    pairs = {(0, 0), (0, 1), (1, 1), (3, 2), (3, 7)}
    found = pieces(source, translation, [(0, 5), (6, 10), (11, 15), (16, 22)], Given(pairs))
    assert [(p.text, p.unsure) for p in found] == [
        ("Chim hót", True),  # overlaps "sing"
        ("hót", True),
        ("", True),  # nothing
        ("rất to vào buổi sáng sớm", True),  # 2 of 6 words matched
    ]
    assert found[2].target_start is None


def test_the_test_stacks_aligner_matches_the_same_words() -> None:
    chunks = [(0, 11), (12, 14), (15, 19)]
    found = pieces("Her commute is long.", "[VI] Her commute is long.", chunks, SameWordsAligner())
    assert [p.text for p in found] == ["Her commute", "is", "long"]


def test_the_align_job_answers_each_sentences_pieces() -> None:
    job: dict[str, Any] = {
        "id": "job-1",
        "type": "translations.align",
        "claimToken": "token-1",
        "attempt": 1,
        "payload": {
            "revisionId": "r",
            "locale": "vi",
            "sentences": [
                {
                    "blockId": "para-1",
                    "start": 0,
                    "source": "Her commute is long.",
                    "translation": "[VI] Her commute is long.",
                    "chunks": [{"start": 0, "end": 11}, {"start": 12, "end": 14}, {"start": 15, "end": 19}],
                }
            ],
        },
    }
    api = FakeApi(job)
    JobRunner(api, SilentFake(), LOG, fake_translations=True).run_next()
    name, variables = api.calls[-1]
    assert name.startswith("Complete")
    assert variables is not None
    assert variables["result"] == {
        "items": [
            {
                "blockId": "para-1",
                "start": 0,
                "texts": ["Her commute", "is", "long"],
                "targets": [[5, 16], [17, 19], [20, 24]],
                "unsure": [False, False, False],
            }
        ]
    }


@pytest.mark.skipif(not os.environ.get("RUN_ALIGNER_MODEL"), reason="downloads the 0.7 GB model; RUN_ALIGNER_MODEL=1")
def test_the_real_model_aligns_english_with_vietnamese() -> None:
    found = pieces(
        "Scientists believe that these birds have special cells.",
        "Các nhà khoa học cho rằng những loài chim này có những tế bào đặc biệt.",
        [(0, 10), (11, 18), (24, 35), (36, 40), (41, 54)],
        BertAligner(),
    )
    # What it gets right; it may also cut a word's other syllable off ("bào đặc" for "tế bào đặc biệt": ADR 0037).
    assert "học" in found[0].text
    assert "chim này" in found[2].text
    assert found[3].text == "có"
    assert "bào" in found[4].text
