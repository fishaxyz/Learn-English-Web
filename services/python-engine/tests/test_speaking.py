"""The speaking bank's worker side (ADR 0042): reading Qwen3-4B's labelled answers, and making questions."""

from content_engine.speaking.bank import (
    FakeSpeakingWriter,
    _translation,
    make_one_set,
    make_questions,
    make_samples,
    make_translations,
    parse_question,
    parse_samples,
)


def test_a_part_1_question_is_one_line() -> None:
    q = parse_question("QUESTION: What do you usually do on weekends?", 1)
    assert q is not None
    assert (q.text, q.prompts) == ("What do you usually do on weekends?", [])


def test_a_part_2_card_has_its_prompts_bold_labels_and_numbers_included() -> None:
    answer = (
        "**QUESTION:** Describe your most memorable holiday\n"
        "**PROMPTS:**\n- where you went\n2. what you did there\n* who you went with\n- and explain why it was special"
    )
    q = parse_question(answer, 2)
    assert q is not None
    assert q.text == "Describe your most memorable holiday"
    assert q.prompts == ["where you went", "what you did there", "who you went with", "and explain why it was special"]


def test_unusable_answers_are_refused() -> None:
    assert parse_question("Here is a question for you.", 1) is None  # no label
    assert parse_question("QUESTION: Describe a park.\nPROMPTS:\n- where it is", 2) is None  # a card needs prompts
    assert parse_question("QUESTION: What is your IELTS band score goal?", 1) is None  # names an exam


def test_sample_answers_and_their_notes() -> None:
    answer = (
        "NATURAL: Well, I'd say it's great.\nIt really is.\nNATURAL NOTE: Contractions and a friendly tone.\n"
        "ACADEMIC: It is, in my view, highly beneficial.\nACADEMIC NOTE: Formal words."
    )
    found = parse_samples(answer)
    assert found is not None
    natural, academic = found
    assert natural.text == "Well, I'd say it's great. It really is."
    assert natural.note == "Contractions and a friendly tone."
    assert academic.text == "It is, in my view, highly beneficial."
    assert parse_samples("NATURAL: Fine.") is None  # both are needed


def test_making_questions_skips_repeats_of_the_bank() -> None:
    writer = FakeSpeakingWriter()
    made = make_questions(writer, "B1", 2, 2, "travel", ["Describe a place you like to visit for travel (B1 1)."])
    assert [m["text"] for m in made] == [
        "Describe a place you like to visit for travel (B1 2).",
        "Describe a place you like to visit for travel (B1 3).",
    ]
    assert made[0]["prompts"] == [
        "where it is",
        "when you go there",
        "what you do there",
        "and explain why you like it",
    ]
    samples = make_samples(writer, "What do you do?", [], "A2", 1)
    sets = samples["sets"]
    assert isinstance(sets, list) and len(sets) == 3


def test_three_different_sets_each_shown_the_earlier_answers() -> None:
    asked: list[list[str]] = []

    class Recording(FakeSpeakingWriter):
        def samples(self, question, prompts, level, part, earlier=(), positions=()):  # type: ignore[no-untyped-def]
            asked.append(list(earlier))
            return super().samples(question, prompts, level, part, earlier, positions)

    made = make_samples(Recording(), "Describe a park.", ["where it is"], "B1", 2, sets=3)
    sets = made["sets"]
    assert isinstance(sets, list)
    assert [s["natural"]["text"] for s in sets] == [
        "Well, honestly, I love it. (B1, sample 1)",
        "Well, honestly, I love it. (B1, sample 2)",
        "Well, honestly, I love it. (B1, sample 3)",
    ]
    # The second set is asked knowing the first's two answers, the third knowing four.
    assert [len(e) for e in asked] == [0, 2, 4]


def test_translations_for_each_answer_and_language() -> None:
    made = make_translations(FakeSpeakingWriter(), [(0, "natural", "Hi."), (0, "academic", "Greetings.")], ["vi", "fr"])
    assert [(m["locale"], m["set"], m["kind"], m["text"]) for m in made] == [
        ("vi", 0, "natural", "[VI] Hi."),
        ("vi", 0, "academic", "[VI] Greetings."),
        ("fr", 0, "natural", "[FR] Hi."),
        ("fr", 0, "academic", "[FR] Greetings."),
    ]


def test_a_translation_loses_the_label_or_quotes_the_model_added() -> None:
    assert _translation("**Translation:** Xin chào.") == "Xin chào."
    assert _translation('"Bonjour, je vais bien."') == "Bonjour, je vais bien."


def test_each_task_says_how_far_it_has_got() -> None:
    steps: list[tuple[int, int]] = []
    record = lambda done, total: steps.append((done, total))  # noqa: E731
    items = [(0, "natural", "Hi."), (0, "academic", "Greetings.")]
    make_translations(FakeSpeakingWriter(), items, ["vi", "fr"], keep_alive=record)
    assert steps == [(1, 4), (2, 4), (3, 4)]
    steps.clear()
    make_samples(FakeSpeakingWriter(), "Do you like music?", [], "B1", 1, 3, keep_alive=record)
    assert steps == [(1, 3), (2, 3)]
    steps.clear()
    make_questions(FakeSpeakingWriter(), "B1", 1, 3, None, [], keep_alive=record)
    assert steps == [(1, 3), (2, 3)]


def test_a_set_says_what_it_argues_for_the_next_one_to_differ() -> None:
    natural, academic = parse_samples(
        "POSITION: Prefers cooking at home: cheaper and relaxing.\nNATURAL: I cook most nights.\n"
        'NATURAL NOTE: cook from scratch", "unwind\nACADEMIC: I generally prepare meals at home.\nACADEMIC NOTE: x'
    ) or (None, None)
    assert natural is not None and academic is not None
    assert natural.position == "Prefers cooking at home: cheaper and relaxing."
    assert natural.text == "I cook most nights."
    assert natural.note == '"cook from scratch", "unwind"'


def test_one_set_written_again_knows_the_others() -> None:
    asked: list[tuple[list[str], int | None]] = []

    class Recording(FakeSpeakingWriter):
        def samples(self, question, prompts, level, part, earlier=(), positions=(), number=None):  # type: ignore[no-untyped-def]
            asked.append((list(earlier), number))
            return super().samples(question, prompts, level, part, earlier, positions, number)

    made = make_one_set(Recording(), "Do you like music?", [], "B1", 1, 1, ["A.", "B.", "C.", "D."])
    assert asked == [(["A.", "B.", "C.", "D."], 1)]
    sets = made["sets"]
    assert isinstance(sets, list) and len(sets) == 1
    assert sets[0]["natural"]["text"] == "Well, honestly, I love it. (B1, sample 2)"
