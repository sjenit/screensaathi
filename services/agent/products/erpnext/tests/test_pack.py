"""The ERPNext pack: prompt, tools, GSTIN check and docs, run through the core."""

import pytest

from app.knowledge.chunks import load_chunks
from app.page_map import find_by_label
from app.product import load_packs
from app.prompt import build_instruction
from app.protocol import PageMap
from app.tools import StepSpec
from products import erpnext
from tests.harness import Harness
from tests.test_tool_declarations import declarations

from .fakes import FakeErpNext

PACK = erpnext.build(FakeErpNext())
TAX_ID, SAVE = "ss-9", "ss-13"


@pytest.fixture
async def h(customer_page: PageMap) -> Harness:
    api = FakeErpNext()
    harness = Harness(customer_page, api, erpnext.build(api))
    await harness.session.update_page(customer_page)
    return harness


def test_load_finds_the_pack_and_reads_its_env(monkeypatch) -> None:
    monkeypatch.setenv("ERPNEXT_URL", "http://erp.example")
    monkeypatch.setenv("ERPNEXT_API_KEY", "k")
    monkeypatch.setenv("ERPNEXT_API_SECRET", "s")
    [pack] = load_packs(only=["erpnext"])
    assert (pack.id, pack.name) == ("erpnext", "ERPNext")
    assert pack.matches("erpnext") and pack.matches("ERPNext")
    client = pack.tickets
    assert str(client._http.base_url) == "http://erp.example"
    assert client._http.headers["authorization"] == "token k:s"


def test_prompt_has_the_erpnext_rules() -> None:
    prompt = build_instruction(PACK)
    assert "helper for ERPNext, an open-source business app (ERP)" in prompt
    assert "Say button, tab and field names exactly as the screen shows them" in prompt
    assert "(GSTINs (ERPNext calls it Tax ID) slowly" in prompt
    assert '"Saved" (or "<name> saved", or "Submitted" for invoices)' in prompt
    assert "cancelling or amending a submitted invoice" in prompt
    assert "RECORDS\n- For questions about specific invoices" in prompt


def test_tool_declarations() -> None:
    decls = declarations(PACK)
    assert list(decls)[-2:] == ["lookup_invoices", "handoff_to_human"]
    params = {name: d.parameters_json_schema or {} for name, d in decls.items()}
    assert params["propose_service_request"]["properties"]["category"]["enum"] == [
        "invoice_cancellation", "gst_details_change", "data_correction", "bug_report", "other",
    ]  # fmt: skip
    assert set(params["lookup_invoices"]["properties"]) == {"number", "customer", "status", "month"}


def test_docs_cover_key_tasks_and_point_at_real_labels(customer_page: PageMap) -> None:
    chunks = load_chunks(PACK.docs_dir)
    slugs = {c.slug for c in chunks}
    assert {"update-customer-gstin", "record-payment", "overdue-invoices"} <= slugs
    assert len(slugs) >= 10
    # The GSTIN article's control is the Tax tab, which the real customer page map names "Tax".
    [target] = {c.target for c in chunks if c.slug == "update-customer-gstin"}
    assert target is not None and find_by_label(customer_page, target.label) is not None


def test_real_page_map_names_the_fields(customer_page: PageMap) -> None:
    labels = {e.id: e.label for e in customer_page.elements}
    assert (labels[TAX_ID], labels[SAVE]) == ("Tax ID", "Save")


async def test_misheard_gstin_in_tax_id_is_refused(h: Harness) -> None:
    bad = [StepSpec(op="type", element_id=TAX_ID, text="08ABCPS9123L1ZQ")]
    result = await h.tools.propose_page_action("Update GSTIN", bad)
    assert "probably misheard. Do not save it" in result["error"]
    assert h.sender.of_type("consent_request") == []


async def test_gstin_update_is_proposed_typed_in_one_piece_and_saved_after_yes(
    h: Harness,
) -> None:
    steps = [
        StepSpec(op="type", element_id=TAX_ID, text="08abcps 9123 l1z8"),
        StepSpec(op="click", element_id=SAVE),
    ]
    proposed = await h.tools.propose_page_action("Update Sharma Electricals' GSTIN", steps)
    assert "Tax ID: 08ABCPS9123L1Z8" in proposed["next"]
    [request] = h.sender.of_type("consent_request")
    assert request.steps[0].text == "08ABCPS9123L1Z8"
    h.read_back()
    await h.session.on_user_final("haan, kar do")
    assert (await h.tools.confirm_action(proposed["action_id"]))["ok"] is True
    [execute] = h.executes()
    assert [(s.op, s.element_id) for s in execute.steps] == [("type", TAX_ID), ("click", SAVE)]


async def test_cancellation_request_is_filed_as_an_erpnext_issue(h: Harness) -> None:
    details = {
        "invoice_number": "ACC-SINV-2026-00003",
        "what_is_wrong": "Wrong quantity, 10 fans billed, 8 delivered",
        "contact": "98250 12345",
    }
    proposed = await h.tools.propose_service_request("invoice_cancellation", "Cancel", details)
    h.read_back()
    await h.session.on_user_final("haan, file kar do")
    assert (await h.tools.confirm_action(proposed["action_id"]))["ok"] is True
    [sent] = h.tickets.requests
    assert sent["category"] == "invoice_cancellation"
    assert sent["details"]["invoice_number"] == "ACC-SINV-2026-00003"


async def test_lookup_invoices_passes_filters(h: Harness) -> None:
    result = await h.tool("lookup_invoices")(customer="Sharma", status="overdue")
    assert result["invoices"][0]["outstanding_amount"] == 30090.0
    assert h.tickets.invoice_queries == [
        {"number": None, "customer": "Sharma", "status": "overdue", "month": None}
    ]
    assert [m.status for m in h.sender.of_type("tool")] == ["started", "done"]


async def test_lookup_rejects_a_bad_status_and_survives_a_down_api(
    customer_page: PageMap,
) -> None:
    h = Harness(customer_page, FakeErpNext(), erpnext.build(FakeErpNext()))
    bad = await h.tool("lookup_invoices")(status="pending")
    assert "Unknown status" in bad["error"]
    down = FakeErpNext(fail=True)
    h = Harness(customer_page, down, erpnext.build(down))
    assert "unavailable" in (await h.tool("lookup_invoices")(number="00003"))["error"]
