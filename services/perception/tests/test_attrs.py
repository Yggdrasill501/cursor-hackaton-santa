import pytest

from perception.attrs import age_band, clean_wish
from perception.entities import detect
from tests.stubs import StubGliner


@pytest.mark.parametrize(
    ("text", "band"),
    [
        ("I'm 7", "6-8"),
        ("I’m 7", "6-8"),
        ("I am 7years old", "6-8"),
        ("I am 10", "9-12"),
        ("I am 4 years old", "0-5"),
        ("age 14", "13+"),
        ("I am happy", None),
        ("I am 123", None),
    ],
)
def test_age_band(text, band):
    assert age_band(text) == band


def no_entities(_text):
    return []


def test_wish_naming_a_child_from_the_letter_is_dropped():
    assert clean_wish("robots like Peter's", no_entities, ["Peter Theil"]) is None


def test_wish_where_gliner_finds_a_name_is_dropped():
    def gliner(text):
        return detect(text, StubGliner(("Peter", "person")))

    assert clean_wish("robots like Peter's", gliner) is None


def test_plain_wish_is_kept_and_trimmed():
    assert (
        clean_wish("  Robotic toy army ", no_entities, ["Peter Theil"])
        == "Robotic toy army"
    )
    assert clean_wish("x" * 60, no_entities) == "x" * 40
    assert clean_wish("", no_entities) is None
