import pytest

from app.language import LanguageTracker, detect_language


@pytest.mark.parametrize(
    ("text", "label"),
    [
        ("મારે GST નંબર બદલવો છે", "Gujarati"),  # acronyms are not a language switch
        ("મારે GST number બદલવો છે", "Gujarati + English"),
        ("મારું બિલ ક્યાં છે", "Gujarati"),
        ("पिछले महीने के इनवॉइस कैसे निकालूं", "Hindi"),
        ("मेरा GST number update कर दो", "Hindi + English"),
        ("Pichhle mahine ke invoices export kaise karu?", "Hinglish"),
        ("mujhe help chahiye", "Hinglish"),
        ("How do I export invoices?", "English"),
        ("haan", "Hinglish"),
        ("24AAACS1234F1ZY", None),  # codes with digits say nothing about language
        ("मेरा जीएसटी नंबर अपडेट कर दो 24AAA CS1234F1ZY", "Hindi"),
        ("123 456", None),
    ],
)
def test_detect_language(text: str, label: str | None) -> None:
    assert detect_language(text) == label


def test_tracker_reports_changes_and_ranks_by_use() -> None:
    tracker = LanguageTracker()
    assert tracker.observe("How do I export invoices?") == "English"
    assert tracker.observe("Pichhle mahine ke invoices kaise karu") == "Hinglish"
    assert tracker.observe("Mera GSTIN kya hai") is None  # still Hinglish
    assert tracker.observe("मेरा नंबर") == "Hindi"
    assert tracker.observe("...") is None
    assert tracker.seen == ["English", "Hinglish", "Hindi"]
    assert tracker.ranked() == ["Hinglish", "English", "Hindi"]
    assert tracker.current == "Hindi"
