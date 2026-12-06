import pytest

from app.consent_words import classify, is_affirmative, is_negative, tokenize

AFFIRMATIVE = [
    "yes", "Yes!", "yeah sure", "ok", "Okay, go ahead.", "sure", "do it", "please do",
    "haan", "ha", "Haanji", "ji haan", "theek hai", "thik hai", "kar do", "kardo",
    "chalega", "bilkul", "haan bhai kar do",
    "हाँ", "हां", "हा", "जी", "जी हाँ", "ठीक है", "कर दो", "करो", "बिल्कुल", "चलेगा",
    "हां, कर दो।", "हाँ जी, ठीक है",
    "હા", "હાં", "બરાબર", "કરી દો", "ચાલશે", "સારું", "હા, કરી દો.",
    "no problem, go ahead", "कोई बात नहीं, कर दो",
]  # fmt: skip

NEGATIVE = [
    "no", "No.", "nahi", "nahin", "mat karo", "ruko", "cancel", "wait", "stop",
    "nahi, mat karo", "no wait", "haan... nahi ruko", "yes, no wait", "don't",
    "नहीं", "मत", "रुको", "नहीं, मत करो", "हाँ नहीं रुको",
    "ના", "નહીં", "રહેવા દો", "હા... ના, રહેવા દો",
]  # fmt: skip

NEITHER = [
    "", "मेरा जीएसटी नंबर क्या है", "what is my GSTIN", "हाथ", "जीएसटी नंबर",
    "करोड़ रुपये", "નામ બદલો", "invoice number SKS-0042", "okra", "nothing", "known",
    "hamara", "stopwatch",
]  # fmt: skip


@pytest.mark.parametrize("text", AFFIRMATIVE)
def test_affirmative(text: str) -> None:
    assert is_affirmative(text)
    assert not is_negative(text)
    assert classify(text) == "yes"


@pytest.mark.parametrize("text", NEGATIVE)
def test_negative_wins(text: str) -> None:
    assert is_negative(text)
    assert not is_affirmative(text)
    assert classify(text) == "no"


@pytest.mark.parametrize("text", NEITHER)
def test_neither(text: str) -> None:
    assert classify(text) is None


def test_tokenize_normalises_case_punctuation_and_danda() -> None:
    assert tokenize("Haan, KAR do!!") == ["haan", "kar", "do"]
    assert tokenize("हाँ।ठीक है॥") == ["हाँ", "ठीक", "है"]


def test_zero_width_joiner_does_not_split_words() -> None:
    assert tokenize("क्‍या") == ["क्या"]


def test_decomposed_unicode_matches_composed_phrase() -> None:
    # "હાં" typed with a separate combining mark still matches after NFC.
    import unicodedata

    assert is_affirmative(unicodedata.normalize("NFD", "हाँ"))
