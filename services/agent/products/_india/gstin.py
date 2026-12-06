"""GSTIN rules shared by Indian product packs: format, check character and clean-up.

A misheard GST number almost always fails the check character, so packs use these in a
FieldCheck to refuse it before the customer is asked for consent."""

from __future__ import annotations

import re

# [0-9], not \d: \d also matches Devanagari and other non-ASCII digits, which crash the checksum.
GSTIN_PATTERN = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$")
BASE36 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
GSTIN_KEY = re.compile(r"gstin|gst[\W_]*(no|num)", re.IGNORECASE)  # service-request detail keys


REPEAT = re.compile(r"\b(DOUBLE|TRIPLE)\s*([A-Z0-9])\b")
NOT_ALNUM = re.compile(r"[^0-9A-Z]")


def normalize_gstin(text: str) -> str:
    """A GSTIN as the form wants it, from however the transcript wrote it ("24 AAA-FJ.1234 r1zc",
    "24 triple A FJ 1234 R1ZC"): uppercase, expand double/triple, drop separators."""
    upper = text.upper()
    upper = REPEAT.sub(lambda m: m[2] * (2 if m[1] == "DOUBLE" else 3), upper)
    return NOT_ALNUM.sub("", upper)


def gstin_check_char(first14: str) -> str:
    """The GSTIN's 15th character: a mod-36 checksum over the first 14 (weights 1, 2, 1, 2...)."""
    total = 0
    for i, char in enumerate(first14):
        product = BASE36.index(char) * (2 if i % 2 else 1)
        total += product // 36 + product % 36
    return BASE36[-total % 36]


def gstin_problem(value: str) -> str | None:
    """Why this is not a well-formed GSTIN, or None if it is."""
    compact = normalize_gstin(value)
    if len(compact) != 15:
        return f"{value!r} has {len(compact)} characters; a GSTIN has 15"
    if not GSTIN_PATTERN.match(compact):
        return f"{value!r} is not in GSTIN format (2 digits, PAN, entity number, Z, check)"
    if gstin_check_char(compact[:14]) != compact[14]:
        return f"{value!r} fails the GSTIN check character, so it was probably misheard"
    return None


def join_gstin(text: str) -> str:
    """Transcripts split a GSTIN ("24AAA CS1234F1ZY", "24-AAA-FJ..."); the form wants one piece."""
    return normalize_gstin(text)
