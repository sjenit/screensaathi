"""ERPNext's own agent tools: live sales-invoice lookups through the ERPNext REST API."""

from app.product import ToolFn
from app.session import CallSession
from app.toolkit import ToolResult, activity, trim
from products.erpnext.client import ErpNextApi, ErpNextError


class InvoiceTools:
    def __init__(self, session: CallSession, api: ErpNextApi) -> None:
        self.session = session
        self._api = api

    def functions(self) -> list[ToolFn]:
        return [self.lookup_invoices]

    @activity("Looking up invoices in ERPNext")
    async def lookup_invoices(
        self, number: str = "", customer: str = "", status: str = "", month: str = ""
    ) -> ToolResult:
        """Look up sales invoices in ERPNext. number = invoice ID or its last digits
        ('ACC-SINV-2026-00003' or '00003'); customer = part of the customer name; status =
        Paid / Unpaid / Overdue / Partly Paid / Draft / Cancelled; month = 'YYYY-MM'. Give at
        least one filter. outstanding_amount is what the customer still owes."""
        try:
            data = await self._api.list_invoices(
                number=number or None,
                customer=customer or None,
                status=status or None,
                month=month or None,
            )
        except ValueError as exc:
            return {"error": str(exc)}
        except ErpNextError as exc:
            return {"error": f"Invoice lookup is unavailable right now ({exc})."}
        return {"invoices": trim(data)}
