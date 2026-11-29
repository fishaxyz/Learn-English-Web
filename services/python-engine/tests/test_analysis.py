from itertools import pairwise

from content_engine.analysis.sentences import analyse, analyse_sentences


def parts_of(text: str) -> list[tuple[str, str]]:
    return [(p["role"], text[p["start"] : p["end"]]) for p in analyse(text)["parts"]]


def test_a_simple_sentence_has_its_subject_verb_object_and_adverbial() -> None:
    text = "Over the past 150 years, the rhythm has been disrupted on an extraordinary scale."
    assert parts_of(text) == [
        ("A", "Over the past 150 years"),
        ("S", "the rhythm"),
        ("V", "has been disrupted"),
        ("A", "on an extraordinary scale"),
    ]


def test_complements_and_clauses_with_the_part_they_play() -> None:
    text = "Birds become confused because the lights that cities use are bright."
    found = analyse(text)
    assert ("C", "confused") in parts_of(text)
    kinds = {(c["kind"], c["role"], text[c["start"] : c["end"]]) for c in found["clauses"]}
    assert ("adverbial", "A", "because the lights that cities use are bright") in kinds
    assert ("relative", None, "that cities use") in kinds
    # A clause's own parts are coloured too: "the lights … are bright".
    assert ("V", "are") in parts_of(text)
    assert ("C", "bright") in parts_of(text)


def test_parts_never_overlap_and_offsets_move_into_the_block() -> None:
    [found] = analyse_sentences([{"blockId": "p1", "start": 10, "text": "Street lamps make the night sky brighter."}])
    spans = sorted((p["start"], p["end"]) for p in found["parts"])
    assert all(a[1] <= b[0] for a, b in pairwise(spans))
    assert spans[0][0] == 10  # "Street lamps", in block offsets
    # The small model reads "the night sky brighter" as one Object: it's marked for an editor's check.
    assert found["unsure"] is True
