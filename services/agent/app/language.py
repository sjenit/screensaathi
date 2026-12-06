"""Label the customer's language from a final transcript, and track languages per call."""

from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass, field

GUJARATI = re.compile(r"[\u0A80-\u0AFF]")
DEVANAGARI = re.compile(r"[\u0900-\u097F]")
LATIN_WORD = re.compile(r"^[A-Za-z]+$")
ACRONYM = re.compile(r"^[A-Z]{2,5}$")  # CSV, PDF, OTP: product terms, not a language switch

# Common Hindi words written in Latin script. Two hits (or one in a short text) => Hinglish.
HINDI_LATIN_WORDS = frozenset(
    """
    hai hain ho tha thi kaise kaisa kya kyu kyun kahan kab kitna kitne karna karo karu karun
    kar karke karde kardo mera meri mere mujhe mujhko hum hame hamara humara aap aapka apna
    apni nahi nahin nai haan han ji bhai yeh ye woh wo kuch sab abhi pehle pichhle pichle
    agla agle mahina mahine ka ki ke ko se mein me par bhi toh to batao bataiye chahiye
    hoga hogi raha rahi rahe wala wali dekho dikhao samjhao kaha liye diya kiya gaya
    """.split()
)


def _latin_words(text: str) -> list[str]:
    """Latin words, leaving out codes with digits (tax IDs, order numbers) and acronyms."""
    tokens = (t.strip(".,!?;:'\"()[]-") for t in text.split())
    return [t.lower() for t in tokens if LATIN_WORD.match(t) and not ACRONYM.match(t)]


def _latin_label(text: str) -> str | None:
    words = _latin_words(text)
    if not words:
        return None
    hindi_hits = sum(w in HINDI_LATIN_WORDS for w in words)
    if hindi_hits >= 2 or (hindi_hits == 1 and len(words) <= 3):
        return "Hinglish"
    return "English"


def detect_language(text: str) -> str | None:
    """'Gujarati', 'Hindi', 'Hinglish', 'English', or a mix like 'Hindi + English'."""
    labels: list[str] = []
    if GUJARATI.search(text):
        labels.append("Gujarati")
    if DEVANAGARI.search(text):
        labels.append("Hindi")
    latin = _latin_label(text)
    if latin and not (latin == "Hinglish" and "Hindi" in labels):
        labels.append(latin)
    return " + ".join(labels) or None


@dataclass
class LanguageTracker:
    """Ordered set of languages heard in one call, how often each was used, and the latest label."""

    seen: list[str] = field(default_factory=list)
    counts: Counter[str] = field(default_factory=Counter)
    current: str | None = None

    def observe(self, text: str) -> str | None:
        """Record a final user transcript; returns the label if it changed."""
        label = detect_language(text)
        if not label:
            return None
        for part in label.split(" + "):
            if part not in self.seen:
                self.seen.append(part)
            self.counts[part] += 1
        changed = label != self.current
        self.current = label
        return label if changed else None

    def ranked(self) -> list[str]:
        """Languages heard, most used first (ties keep the order they were first heard)."""
        return sorted(self.seen, key=lambda lang: -self.counts[lang])
