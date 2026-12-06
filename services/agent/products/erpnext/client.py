"""Async client for the ERPNext REST API: sales-invoice records, and support tickets as Issues.

Who does what:
  ErpNextClient.list_invoices        -> GET  /api/resource/Sales Invoice (filters, newest first)
  ErpNextClient.create_support_request -> POST /api/resource/Issue (ERPNext's own helpdesk)

Auth is an ERPNext API key pair: "Authorization: token <key>:<secret>".
"""

from __future__ import annotations

import calendar
import html
import json
import re
from typing import Any, Protocol

import httpx

from app.product import ProductError

TIMEOUT_SECONDS = 5.0
MAX_INVOICES = 10
INVOICE_FIELDS = (
    "name",
    "customer",
    "posting_date",
    "due_date",
    "grand_total",
    "outstanding_amount",
    "status",
)
# ERPNext's Sales Invoice statuses, keyed by how the model may write them.
STATUSES = {
    s.lower(): s
    for s in (
        "Draft",
        "Unpaid",
        "Overdue",
        "Partly Paid",
        "Paid",
        "Return",
        "Credit Note Issued",
        "Cancelled",
    )
}
PRIORITIES = {"low": "Low", "normal": "Medium", "high": "High"}
MONTH = re.compile(r"^(\d{4})-(\d{2})$")


class ErpNextError(ProductError):
    """ERPNext is unreachable or returned an error."""


class ErpNextApi(Protocol):
    async def list_invoices(
        self,
        *,
        number: str | None = None,
        customer: str | None = None,
        status: str | None = None,
        month: str | None = None,
    ) -> Any: ...

    async def create_support_request(
        self,
        *,
        category: str,
        subject: str,
        details: dict[str, str],
        priority: str,
        call_id: str,
    ) -> dict[str, Any]: ...


def invoice_filters(
    number: str | None, customer: str | None, status: str | None, month: str | None
) -> list[list[Any]]:
    """ERPNext list filters. Unknown statuses or months raise ValueError (told to the model)."""
    filters: list[list[Any]] = []
    if number:
        filters.append(["name", "like", f"%{number.strip()}%"])
    if customer:
        filters.append(["customer", "like", f"%{customer.strip()}%"])
    if status:
        wanted = STATUSES.get(status.strip().lower())
        if wanted is None:
            choices = ", ".join(STATUSES.values())
            raise ValueError(f"Unknown status {status!r}. Use one of: {choices}")
        filters.append(["status", "=", wanted])
    if month:
        match = MONTH.match(month.strip())
        if not match:
            raise ValueError(f"Month {month!r} must look like YYYY-MM")
        year, mon = int(match[1]), int(match[2])
        last = calendar.monthrange(year, mon)[1]
        filters.append(["posting_date", "between", [f"{month}-01", f"{month}-{last:02d}"]])
    return filters


def issue_description(category: str, details: dict[str, str], call_id: str) -> str:
    """The Issue body: every intake answer on its own line (ERPNext stores HTML)."""
    rows = "".join(
        f"<li><b>{html.escape(key.replace('_', ' ').capitalize())}</b>: {html.escape(value)}</li>"
        for key, value in details.items()
    )
    return (
        f"<p>Filed by ScreenSaathi during a support call (call {html.escape(call_id)}).</p>"
        f"<p>Category: {html.escape(category)}</p><ul>{rows}</ul>"
    )


class ErpNextClient:
    def __init__(
        self,
        base_url: str,
        api_key: str = "",
        api_secret: str = "",
        transport: httpx.AsyncBaseTransport | None = None,
    ):
        headers = {"Accept": "application/json"}
        if api_key and api_secret:
            headers["Authorization"] = f"token {api_key}:{api_secret}"
        self._http = httpx.AsyncClient(
            base_url=base_url, headers=headers, timeout=TIMEOUT_SECONDS, transport=transport
        )

    async def aclose(self) -> None:
        await self._http.aclose()

    async def _request(self, method: str, path: str, **kwargs: Any) -> Any:
        try:
            response = await self._http.request(method, path, **kwargs)
            response.raise_for_status()
            return response.json()
        except httpx.HTTPStatusError as exc:
            detail = exc.response.text[:200]
            raise ErpNextError(f"ERPNext {exc.response.status_code}: {detail}") from exc
        except (httpx.HTTPError, ValueError) as exc:
            raise ErpNextError(f"ERPNext unavailable: {exc.__class__.__name__}") from exc

    async def list_invoices(
        self,
        *,
        number: str | None = None,
        customer: str | None = None,
        status: str | None = None,
        month: str | None = None,
    ) -> Any:
        params = {
            "fields": json.dumps(INVOICE_FIELDS),
            "filters": json.dumps(invoice_filters(number, customer, status, month)),
            "order_by": "posting_date desc",
            "limit_page_length": str(MAX_INVOICES),
        }
        result = await self._request("GET", "/api/resource/Sales Invoice", params=params)
        return result.get("data", []) if isinstance(result, dict) else result

    async def create_support_request(
        self,
        *,
        category: str,
        subject: str,
        details: dict[str, str],
        priority: str,
        call_id: str,
    ) -> dict[str, Any]:
        body = {
            "subject": subject[:140],
            "description": issue_description(category, details, call_id),
            "priority": PRIORITIES.get(priority, "Medium"),
        }
        result = await self._request("POST", "/api/resource/Issue", json=body)
        issue = result.get("data") if isinstance(result, dict) else None
        if not isinstance(issue, dict) or "name" not in issue:
            raise ErpNextError("ERPNext returned no Issue id")
        return {"id": issue["name"], "status": issue.get("status", "Open")}
