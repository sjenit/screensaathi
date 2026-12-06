from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.protocol import PageMap

FIXTURES = Path(__file__).parent / "fixtures"


def load_page(name: str) -> PageMap:
    return PageMap.model_validate(json.loads((FIXTURES / f"{name}.json").read_text()))


# Both pages were captured from a real ERPNext 16 site by the extension's own extractor, then
# trimmed to the elements the tests need and renumbered.
@pytest.fixture
def customer_page() -> PageMap:
    """Customer Sharma Electricals, Tax tab: ss-9 textbox "Tax ID", ss-13 button "Save"."""
    return load_page("customer_page")


@pytest.fixture
def invoice_page() -> PageMap:
    """Sales invoice ACC-SINV-2026-00003: ss-8 button "Create" (Create > Payment)."""
    return load_page("invoice_page")
