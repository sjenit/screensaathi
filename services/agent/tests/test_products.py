"""The core serves any product pack, and knows nothing about a specific product."""

import json
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import call_handler
from app.config import Settings
from app.main import create_app
from app.product import FieldCheck, ProductPack, PromptParts, load_packs
from app.prompt import build_instruction
from app.protocol import PageMap
from app.records import CallReport
from app.reports import product_context
from app.services import Services
from app.store import MemoryStore
from app.toolkit import ToolResult, activity
from app.tools import StepSpec

from .fakes import FakeReporter, make_pack, make_products
from .harness import Harness
from .test_tool_declarations import declarations

APP_DIR = Path(__file__).parent.parent / "app"
# Words from the products this repo ships. The core must not know any of them.
PRODUCT_WORDS = re.compile(r"bahibook|erpnext|\bgst|invoice|billing", re.IGNORECASE)


def test_core_has_no_product_specific_words() -> None:
    hits = [
        f"{path.relative_to(APP_DIR)}:{n}: {line.strip()}"
        for path in sorted(APP_DIR.rglob("*.py"))
        for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1)
        if PRODUCT_WORDS.search(line)
    ]
    assert hits == []


def test_prompt_is_built_from_the_pack() -> None:
    plain = build_instruction(make_pack())
    assert "helper for TestShop, an online store for testing." in plain
    assert "RECORDS" not in plain
    assert "Staff-only changes cannot be done on screen" in plain
    assert not PRODUCT_WORDS.search(plain)

    rich = build_instruction(
        make_pack(
            prompt=PromptParts(
                description="a {braced} app",
                speech_rules=("Say prices in dollars.",),
                spoken_codes="order numbers",
                staff_only_example="closing an account",
                intake_fields="reason and a contact number",
                records=("For order questions, call lookup_orders.",),
            )
        )
    )
    assert "a {braced} app" in rich  # pack text is never run through str.format
    assert "- Say prices in dollars." in rich
    assert "(order numbers slowly, in small groups)" in rich
    assert "Staff-only changes (for example closing an account) cannot" in rich
    assert "at a time - reason and a contact number." in rich
    assert "RECORDS\n- For order questions, call lookup_orders." in rich


def test_category_enum_comes_from_the_pack_and_always_allows_handoff() -> None:
    pack = make_pack(request_categories=("refund_review", "other", "plan_change"))
    assert pack.categories == ("refund_review", "plan_change", "other")
    params = declarations(pack)["propose_service_request"].parameters_json_schema or {}
    assert params["properties"]["category"]["enum"] == ["refund_review", "plan_change", "other"]


async def test_the_tool_the_model_gets_files_a_request(customer_page: PageMap) -> None:
    h = Harness(customer_page)
    tool = h.tool("propose_service_request")  # the enum wrapper from functions()
    result = await tool(category="address_change", subject="Move", details={"city": "Surat"})
    assert result["status"].startswith("awaiting_consent")
    [request] = h.sender.of_type("consent_request")
    assert request.request.category == "address_change"


async def test_unknown_category_is_refused(customer_page: PageMap) -> None:
    h = Harness(customer_page)
    result = await h.tools.propose_service_request("gst_registration_change", "x", {})
    assert "Unknown category" in result["error"]
    assert h.sender.of_type("consent_request") == []


class OrderTools:
    def __init__(self, session) -> None:
        self.session = session

    @activity("Looking up your order")
    async def lookup_order(self, number: str) -> ToolResult:
        """Look up one order."""
        return {"order": number}


async def test_pack_tools_are_offered_before_the_handoff(customer_page: PageMap) -> None:
    pack = make_pack(tools=lambda session: [OrderTools(session).lookup_order])
    h = Harness(customer_page, pack=pack)
    names = [fn.__name__ for fn in h.tools.functions()]
    assert names[-2:] == ["lookup_order", "handoff_to_human"]
    assert await h.tool("lookup_order")(number="A-1") == {"order": "A-1"}
    assert [m.status for m in h.sender.of_type("tool")] == ["started", "done"]
    assert "lookup_order" in declarations(pack)


PIN = FieldCheck(
    name="PIN code",
    is_field=lambda element: "pin" in element.label.lower(),
    is_detail=lambda key: "pin" in key.lower(),
    problem=lambda text: None if re.fullmatch(r"[0-9]{6}", text) else f"{text!r} is not 6 digits",
    clean=lambda text: "".join(text.split()),
)


def pin_page(page: PageMap) -> PageMap:
    data = page.model_dump()
    data["elements"][0] = {**data["elements"][0], "label": "PIN code", "role": "textbox"}
    return PageMap.model_validate(data)


async def test_pack_field_checks_clean_and_reject_values(customer_page: PageMap) -> None:
    page = pin_page(customer_page)
    h = Harness(page, pack=make_pack(field_checks=(PIN,)))
    await h.session.update_page(page)
    pin_id = page.elements[0].id

    bad = await h.tools.propose_page_action(
        "x", [StepSpec(op="type", element_id=pin_id, text="12")]
    )
    assert "is not 6 digits. Do not save it" in bad["error"]
    spaced = [StepSpec(op="type", element_id=pin_id, text="380 015")]
    assert "action_id" in await h.tools.propose_page_action("x", spaced)
    [request] = h.sender.of_type("consent_request")
    assert request.steps[0].text == "380015"

    filed = await h.tools.propose_service_request("address_change", "x", {"new_pin": "38"})
    assert "is not 6 digits" in filed["error"]


def test_report_prompt_describes_the_product() -> None:
    assert product_context(make_pack(report_topics=("track order",)), "TestShop") == (
        "TestShop, an online store for testing",
        '"track order"',
    )
    assert product_context(None, "Other")[0] == "Other"


def test_packs_are_found_by_id_or_name_and_folder(tmp_path: Path, monkeypatch) -> None:
    pkg = tmp_path / "fakepacks"
    (pkg / "shop").mkdir(parents=True)
    (pkg / "_template").mkdir()
    (pkg / "__init__.py").write_text("")
    (pkg / "_template" / "__init__.py").write_text("raise RuntimeError('never imported')")
    (pkg / "shop" / "__init__.py").write_text(
        "from tests.fakes import make_pack\ndef load():\n    return make_pack(id='shop')\n"
    )
    monkeypatch.syspath_prepend(str(tmp_path))
    [pack] = load_packs("fakepacks")
    assert isinstance(pack, ProductPack)
    assert pack.matches("shop") and pack.matches(" testshop ") and not pack.matches("other")
    with pytest.raises(ValueError, match="No product pack for"):
        load_packs("fakepacks", only=["missing"])


def test_unknown_product_ends_the_call_with_a_clear_error(monkeypatch) -> None:
    monkeypatch.setattr(call_handler, "LiveCall", None)  # must never be reached
    services = Services(
        settings=Settings(),
        store=MemoryStore(),
        products=make_products(),
        reporter=FakeReporter(CallReport(customer_summary="x", resolution="resolved")),
    )
    with (
        TestClient(create_app(services, warm_index=False)) as client,
        client.websocket_connect("/ws/call") as ws,
    ):
        ws.send_text(json.dumps({"type": "start", "product": "SomethingElse"}))
        error = json.loads(ws.receive_text())
    assert error["type"] == "error" and error["fatal"] is True
    assert "does not serve 'SomethingElse' (it serves: TestShop)" in error["message"]
