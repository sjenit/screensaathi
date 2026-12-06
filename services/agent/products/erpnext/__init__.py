"""ERPNext: a real, open-source ERP (by Frappe) that Indian small businesses run for GST invoicing.

No ERPNext code is changed: the agent reads and acts on its normal pages, looks up invoices and
files support Issues through its REST API.
"""

from __future__ import annotations

import os
from pathlib import Path

from app.product import FieldCheck, ProductPack, PromptParts, ToolFn
from app.protocol import PageElement
from app.session import CallSession
from products._india.gstin import GSTIN_KEY, gstin_problem, join_gstin
from products.erpnext.client import ErpNextApi, ErpNextClient
from products.erpnext.tools import InvoiceTools

DOCS_DIR = Path(__file__).parent / "docs"

PROMPT = PromptParts(
    description=(
        "an open-source business app (ERP) that Indian small businesses use for GST invoices, "
        "payments, customers, stock and accounts. Its screens are in English"
    ),
    speech_rules=(
        "Say amounts in Indian format (1,25,000 rupees; lakh, crore). Read GSTINs slowly, in "
        "small groups.",
        "Say button, tab and field names exactly as the screen shows them (Save, Submit, Create, "
        "Tax ID), even when you speak Hindi or Gujarati, so the customer can find them.",
        "Invoice IDs look like ACC-SINV-2026-00003: say only the customer and the last number "
        "('Sharma Electricals ka invoice number 3') unless the customer asks for the full ID.",
    ),
    spoken_codes="GSTINs (ERPNext calls it Tax ID)",
    success_message='"Saved" (or "<name> saved", or "Submitted" for invoices)',
    staff_only_example=(
        "cancelling or amending a submitted invoice, which the accountant must approve"
    ),
    intake_fields=(
        "invoice number, customer, what is wrong, the correct details, whether goods came back, "
        "and a contact number"
    ),
    records=(
        "For questions about specific invoices or what a customer still owes (paid or not, "
        "outstanding amount, due dates, overdue), call lookup_invoices and answer from the "
        "result. outstanding_amount is what is still due. If the lookup fails, say you cannot "
        "check right now and show them the Sales Invoice list and its Status filter.",
    ),
)


def is_tax_id_field(element: PageElement) -> bool:
    label = element.label.lower()
    return label.startswith("tax id") or "gstin" in label


GSTIN = FieldCheck(
    name="GSTIN",
    is_field=is_tax_id_field,
    is_detail=lambda key: bool(GSTIN_KEY.search(key)),
    problem=gstin_problem,
    clean=join_gstin,
)


def build(api: ErpNextApi) -> ProductPack:
    """The pack around one API client (tests pass a fake)."""

    def tools(session: CallSession) -> list[ToolFn]:
        return InvoiceTools(session, api).functions()

    return ProductPack(
        id="erpnext",
        name="ERPNext",
        prompt=PROMPT,
        docs_dir=DOCS_DIR,
        tickets=api,
        request_categories=(
            "invoice_cancellation",
            "gst_details_change",
            "data_correction",
            "bug_report",
        ),
        tools=tools,
        field_checks=(GSTIN,),
        warm_query="create sales invoice",
        report_topics=("record payment", "customer gstin", "overdue invoices"),
    )


def load() -> ProductPack:
    """Called by the core at startup. ERPNEXT_URL, ERPNEXT_API_KEY, ERPNEXT_API_SECRET."""
    url = os.environ.get("ERPNEXT_URL", "").strip() or "http://localhost:8090"
    key = os.environ.get("ERPNEXT_API_KEY", "").strip()
    secret = os.environ.get("ERPNEXT_API_SECRET", "").strip()
    return build(ErpNextClient(url, key, secret))
