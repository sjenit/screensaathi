import json

import httpx
import pytest

from products.erpnext.client import ErpNextClient, ErpNextError, invoice_filters


def client(handler) -> ErpNextClient:
    return ErpNextClient("http://erp", "k", "s", transport=httpx.MockTransport(handler))


def test_invoice_filters() -> None:
    assert invoice_filters("00003", "Sharma", "partly paid", "2026-11") == [
        ["name", "like", "%00003%"],
        ["customer", "like", "%Sharma%"],
        ["status", "=", "Partly Paid"],
        ["posting_date", "between", ["2026-11-01", "2026-11-30"]],
    ]
    assert invoice_filters(None, None, None, None) == []
    with pytest.raises(ValueError, match="Unknown status"):
        invoice_filters(None, None, "pending", None)
    with pytest.raises(ValueError, match="YYYY-MM"):
        invoice_filters(None, None, None, "November")


async def test_list_invoices_sends_filters_and_token() -> None:
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["auth"] = request.headers.get("authorization")
        seen["path"] = request.url.path
        seen["filters"] = json.loads(request.url.params["filters"])
        return httpx.Response(200, json={"data": [{"name": "ACC-SINV-2026-00003"}]})

    result = await client(handler).list_invoices(status="Overdue")
    assert result == [{"name": "ACC-SINV-2026-00003"}]
    assert seen == {
        "auth": "token k:s",
        "path": "/api/resource/Sales Invoice",
        "filters": [["status", "=", "Overdue"]],
    }


async def test_support_request_becomes_an_issue() -> None:
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["path"] = request.url.path
        seen["body"] = json.loads(request.content)
        return httpx.Response(200, json={"data": {"name": "ISS-2026-00001", "status": "Open"}})

    created = await client(handler).create_support_request(
        category="other",
        subject="Refund <dispute>",
        details={"invoice_number": "ACC-SINV-2026-00003"},
        priority="high",
        call_id="c1",
    )
    assert created == {"id": "ISS-2026-00001", "status": "Open"}
    assert seen["path"] == "/api/resource/Issue"
    assert seen["body"]["priority"] == "High"
    assert seen["body"]["subject"] == "Refund <dispute>"
    assert "<b>Invoice number</b>: ACC-SINV-2026-00003" in seen["body"]["description"]
    assert "call c1" in seen["body"]["description"]


async def test_errors_become_erpnext_errors() -> None:
    def down(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused")

    with pytest.raises(ErpNextError, match="unavailable"):
        await client(down).list_invoices(number="1")

    def rejected(request: httpx.Request) -> httpx.Response:
        return httpx.Response(403, json={"exc_type": "PermissionError"})

    with pytest.raises(ErpNextError, match="403"):
        await client(rejected).create_support_request(
            category="other", subject="s", details={}, priority="low", call_id="c"
        )
