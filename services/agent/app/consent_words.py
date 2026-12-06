"""Detect spoken yes / no in English, Hinglish (Latin), Hindi (Devanagari) and Gujarati.

Text is normalised (NFC, lower case, punctuation and symbols to spaces) and split into tokens.
Phrases match as whole token sequences, so "जी" never matches inside "जीएसटी" and "ના" never
matches inside "નામ". A negative anywhere wins over an affirmative ("nahi, mat karo", "no wait").
"""

from __future__ import annotations

import unicodedata
from functools import cache
from typing import Literal

Decision = Literal["yes", "no"]

AFFIRMATIVE = (
    # English
    "yes", "yeah", "yep", "yup", "ok", "okay", "okey", "sure", "go ahead", "do it",
    "please do", "please go ahead", "alright", "all right", "fine", "confirm", "confirmed",
    # Hinglish (Latin)
    "haan", "han", "ha", "haa", "haanji", "haan ji", "han ji", "ji haan", "ji han", "ji",
    "theek hai", "thik hai", "theek he", "thik he", "kar do", "kardo", "kar dijiye",
    "kar dijie", "kariye", "karo", "chalega", "bilkul", "barabar", "kari do", "chalse",
    # Hindi (Devanagari)
    "हाँ", "हां", "हा", "हाँ जी", "हांजी", "जी", "जी हाँ", "जी हां", "ठीक है", "कर दो",
    "कर दीजिए", "कर दीजिये", "करो", "करिए", "बिल्कुल", "बिलकुल", "चलेगा", "ओके", "यस",
    # Gujarati
    "હા", "હાં", "હા જી", "બરાબર", "કરી દો", "કરી નાખો", "ચાલશે", "સારું", "ઓકે",
)  # fmt: skip

NEGATIVE = (
    # English
    "no", "nope", "not now", "dont", "do not", "cancel", "wait", "stop", "hold on",
    "never mind",
    # Hinglish (Latin)
    "nahi", "nahin", "nai", "nahi ji", "mat", "mat karo", "mat kar", "mat kijiye", "ruko",
    "ruk", "ruk jao", "rukiye", "rehne do", "rahne do", "nako",
    # Hindi (Devanagari)
    "नहीं", "नही", "मत", "मत करो", "रुको", "रुकिए", "रुक जाओ", "रहने दो", "कैंसल",
    # Gujarati
    "ના", "નહીં", "નહિ", "રહેવા દો", "રોકો", "ઊભા રહો",
)  # fmt: skip

# Idioms that contain a negative word but mean "fine" - removed before the negative check.
NEUTRAL_IDIOMS = (
    "no problem", "koi baat nahi", "koi baat nahin", "koi dikkat nahi", "koi problem nahi",
    "कोई बात नहीं", "कोई दिक्कत नहीं", "કોઈ વાંધો નહીં", "વાંધો નહીં",
)  # fmt: skip

_APOSTROPHES = str.maketrans("", "", "'’`")


def _clean_char(ch: str) -> str:
    category = unicodedata.category(ch)
    if category == "Cf":  # zero-width joiners inside Indic words: drop, do not split
        return ""
    return " " if category[0] in "PSZC" else ch


def tokenize(text: str) -> list[str]:
    """NFC + lower case; punctuation, symbols and separators become spaces."""
    text = unicodedata.normalize("NFC", text).lower().translate(_APOSTROPHES)
    return "".join(_clean_char(ch) for ch in text).split()


@cache
def _phrase_tokens(phrases: tuple[str, ...]) -> tuple[tuple[str, ...], ...]:
    return tuple(tuple(tokenize(p)) for p in phrases)


def _find(tokens: list[str], phrase: tuple[str, ...]) -> int:
    n = len(phrase)
    for start in range(len(tokens) - n + 1):
        if tuple(tokens[start : start + n]) == phrase:
            return start
    return -1


def _contains_any(tokens: list[str], phrases: tuple[str, ...]) -> bool:
    return any(_find(tokens, p) >= 0 for p in _phrase_tokens(phrases))


def _strip_idioms(tokens: list[str]) -> list[str]:
    for idiom in _phrase_tokens(NEUTRAL_IDIOMS):
        while (start := _find(tokens, idiom)) >= 0:
            tokens = tokens[:start] + tokens[start + len(idiom) :]
    return tokens


def is_negative(text: str) -> bool:
    return _contains_any(_strip_idioms(tokenize(text)), NEGATIVE)


def is_affirmative(text: str) -> bool:
    """True only for a clear yes: an affirmative phrase and no negative one."""
    return not is_negative(text) and _contains_any(tokenize(text), AFFIRMATIVE)


def classify(text: str) -> Decision | None:
    if is_negative(text):
        return "no"
    if is_affirmative(text):
        return "yes"
    return None
