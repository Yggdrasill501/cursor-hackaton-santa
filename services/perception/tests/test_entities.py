from pathlib import Path

from perception.entities import detect, occurrences
from tests.stubs import StubGliner

PROP_LETTER = (
    (Path(__file__).parents[1] / "fixtures" / "prop-letter.txt").read_text().strip()
)
NOBODY = StubGliner()


def triples(entities):
    return [(e.text, e.type, e.start, e.end) for e in entities]


def test_prop_letter_with_a_gliner_that_finds_only_the_full_name():
    found = detect(PROP_LETTER, StubGliner(("Peter Theil", "person")))
    assert triples(found) == [
        ("Peter Theil", "CHILD", 22, 33),
        ("west st.", "ADDRESS", 160, 168),
        ("NY", "CITY", 169, 171),
        ("Peter", "CHILD", 178, 183),
    ]


def test_prop_letter_as_qwen_reads_it():
    """Qwen writes "7 years" with a space; the same four entities, shifted by one."""
    text = PROP_LETTER.replace("7years", "7 years")
    found = detect(text, StubGliner(("Peter Theil", "person")))
    assert [(e.text, e.type) for e in found] == [
        ("Peter Theil", "CHILD"),
        ("west st.", "ADDRESS"),
        ("NY", "CITY"),
        ("Peter", "CHILD"),
    ]
    assert all(text[e.start : e.end] == e.text for e in found)


def test_numbered_address_splits_from_the_city():
    text = "I live at Vánoční 24, Brno."
    assert triples(detect(text, NOBODY)) == [
        ("Vánoční 24", "ADDRESS", 10, 20),
        ("Brno", "CITY", 22, 26),
    ]


def test_gliner_address_with_the_city_inside_is_split():
    text = "I live at Vánoční 24, Brno."
    found = detect(text, StubGliner(("Vánoční 24, Brno", "street address")))
    assert [(e.text, e.type) for e in found] == [
        ("Vánoční 24", "ADDRESS"),
        ("Brno", "CITY"),
    ]


def test_lowercase_street_then_city():
    found = detect("west st. NY", StubGliner(("west st. NY", "street address")))
    assert triples(found) == [("west st.", "ADDRESS", 0, 8), ("NY", "CITY", 9, 11)]


def test_santa_is_dropped():
    text = "Dear Santa, my name is Peter Theil."
    found = detect(text, StubGliner(("Santa", "person"), ("Peter Theil", "person")))
    assert [(e.text, e.type) for e in found] == [("Peter Theil", "CHILD")]


def test_propagation_tags_every_occurrence_with_diacritics_folded():
    text = "Já jsem Tomáš. Love, TOMAS"
    found = detect(text, StubGliner(("Tomáš", "person")))
    assert [(e.text, e.type) for e in found] == [("Tomáš", "CHILD"), ("TOMAS", "CHILD")]


def test_email_and_phone():
    text = "Write to mum@example.com or call +420 777 123 456."
    found = detect(text, NOBODY)
    assert [(e.text, e.type) for e in found] == [
        ("mum@example.com", "EMAIL"),
        ("+420 777 123 456", "PHONE"),
    ]


def test_whole_words_only():
    assert occurrences("Sunny days in NY", "NY") == [(14, 16)]
    assert occurrences("Petra and Peter", "Pete") == []


def test_wide_greeting_and_sign_off_spans_are_trimmed():
    """GLiNER widens person spans over "Dear Santa" and "Love, Peter"; the subject stays Peter Theil."""
    found = detect(
        PROP_LETTER,
        StubGliner(
            ("Dear Santa", "person"),
            ("Peter Theil", "person"),
            ("Love, Peter", "person"),
        ),
    )
    assert triples(found) == [
        ("Peter Theil", "CHILD", 22, 33),
        ("west st.", "ADDRESS", 160, 168),
        ("NY", "CITY", 169, 171),
        ("Peter", "CHILD", 178, 183),
    ]


def test_greeting_glued_to_the_name_is_trimmed():
    text = "Dear Santa Claus, love Anna"
    found = detect(text, StubGliner(("Santa Claus, love Anna", "person")))
    assert triples(found) == [("Anna", "CHILD", 23, 27)]


def test_lowercase_person_span_is_dropped():
    found = detect(PROP_LETTER, StubGliner(("anti-christ", "person")))
    assert [(e.text, e.type) for e in found] == [
        ("west st.", "ADDRESS"),
        ("NY", "CITY"),
    ]
