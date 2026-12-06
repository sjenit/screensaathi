"""A fake ERPNext API: support Issues plus sales-invoice records."""

from typing import Any

from products.erpnext.client import ErpNextError, invoice_filters
from tests.fakes import FakeTickets


class FakeErpNext(FakeTickets):
    def __init__(self, fail: bool = False) -> None:
        super().__init__(fail)
        self.invoice_queries: list[dict[str, Any]] = []

    def _check(self) -> None:
        if self.fail:
            raise ErpNextError("ERPNext unavailable: ConnectError")

    async def list_invoices(self, **filters: Any) -> Any:
        self._check()
        invoice_filters(**filters)  # same validation as the real client
        self.invoice_queries.append(filters)
        return [
            {
                "name": "ACC-SINV-2026-00003",
                "customer": "Sharma Electricals",
                "status": "Overdue",
                "grand_total": 30090.0,
                "outstanding_amount": 30090.0,
            }
        ]
