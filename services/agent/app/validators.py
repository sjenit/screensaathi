"""Run a product's field checks on values the model wants to type or file, so a misheard value
is caught before the customer is asked for consent. The checks themselves live in the packs."""

from __future__ import annotations

from collections.abc import Iterable

from app.product import FieldCheck
from app.protocol import PageElement


def _for_field(checks: Iterable[FieldCheck], element: PageElement) -> FieldCheck | None:
    return next((c for c in checks if c.is_field(element)), None)


def clean_typed_value(checks: Iterable[FieldCheck], element: PageElement, text: str) -> str:
    """Normalise a value for its field (e.g. join a code the transcript split into pieces)."""
    check = _for_field(checks, element)
    return check.clean(text) if check else text


def typed_value_problem(
    checks: Iterable[FieldCheck], element: PageElement, text: str
) -> str | None:
    """Field-specific check for a 'type' step; None if the value looks fine."""
    check = _for_field(checks, element)
    return check.problem(text) if check and text.strip() else None


def details_problem(checks: Iterable[FieldCheck], details: dict[str, str]) -> str | None:
    """Check a service request's details, so staff never get a misheard value."""
    for key, value in details.items():
        for check in checks:
            if check.is_detail(key) and value.strip() and (problem := check.problem(value)):
                return problem
    return None
