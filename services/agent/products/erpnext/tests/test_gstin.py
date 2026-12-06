"""The shared GSTIN rules accept a GSTIN however the transcript writes it."""

import pytest

from products._india.gstin import gstin_problem, join_gstin

GSTIN = "24AAAFJ1234R1ZC"


@pytest.mark.parametrize(
    "heard",
    [
        "24AAAFJ1234R1ZC",
        "24 AAA FJ 1234 R1ZC",
        "24A A A F J 1 2 3 4 R 1 Z C",
        "24-AAA-FJ-1234-R1ZC",
        "24.aaa.fj.1234.r1zc",
        "24 triple A FJ 1234 R 1 Z C",
        "24 double A A FJ 1234 R1ZC",
        "24\u00a0AAAFJ1234R1ZC",  # non-breaking space
    ],
)
def test_gstin_is_accepted_however_it_is_written(heard: str) -> None:
    assert join_gstin(heard) == GSTIN
    assert gstin_problem(heard) is None


def test_a_misheard_gstin_is_still_refused() -> None:
    assert "check character" in (gstin_problem("24AAAAA1234R1ZC") or "")  # F J heard as A A
    assert "15" in (gstin_problem("24AAAFJ1234R1Z") or "")  # a character missing
