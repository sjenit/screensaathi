"""Manual check: do Hindi / Gujarati / Hinglish questions find the right English help article?

Uses the real embedding model (costs a fraction of a cent). Run:
  uv run python -m products.erpnext.check_retrieval
"""

from __future__ import annotations

import asyncio

from app.config import load_settings
from app.knowledge.chunks import load_chunks
from app.knowledge.embedder import GeminiEmbedder
from app.knowledge.retriever import Retriever
from app.product import CACHE_DIR
from products.erpnext import DOCS_DIR

CASES = [
    ("Sharma Electricals ka GST number kahan update karu?", "update-customer-gstin"),
    ("ग्राहक का GSTIN बदलना है", "update-customer-gstin"),
    ("પેમેન્ટ આવી ગયું છે, બિલ પર કેવી રીતે નાખું?", "record-payment"),
    ("payment aa gaya, invoice paid kaise karu", "record-payment"),
    ("kaun kaun se bill overdue hai, kisne paisa nahi diya?", "overdue-invoices"),
    ("नया बिल कैसे बनाऊं?", "create-sales-invoice"),
    ("naya customer kaise add karu", "add-customer"),
    ("pichhle mahine ke invoices Excel mein chahiye CA ke liye", "export-invoices"),
    ("IGST kyu lag raha hai Jaipur wale customer ko?", "gst-cgst-sgst-igst"),
    ("submit kiya hua invoice galat hai, cancel karna hai", "cancel-amend-invoice"),
    ("Draft aur Unpaid mein kya fark hai?", "invoice-statuses"),
    ("આ ફોર્મ માં તો ઘણું બધું છે, મારે શું ભરવાનું?", "fill-payment-entry"),
    ("payment entry form mein kya bharna hai?", "fill-payment-entry"),
    ("Mode of Payment kya daalun?", "fill-payment-entry"),
    # A full add-customer conversation
    ("Mujhe ek naya customer jodna hai, Surat ke Joshi Electricals. Kaise karun?", "add-customer"),
    ("Surat wale customer ke bill mein GST kaunsa lagega?", "gst-cgst-sgst-igst"),
    ("હવે એનો GST નંબર ક્યાં નાખવાનો? બતાવો ને.", "update-customer-gstin"),
]


async def main() -> None:
    settings = load_settings()
    retriever = Retriever(
        GeminiEmbedder(settings.project, settings.live_location, settings.embed_model),
        load_chunks(DOCS_DIR),
        CACHE_DIR / "erpnext.json",
    )
    passed = 0
    for query, expected in CASES:
        hits = await retriever.search(query, k=3)
        top = [h.chunk.slug for h in hits]
        ok = top[0] == expected
        passed += ok
        print(f"{'PASS' if ok else 'FAIL'}  {query}\n      top-3: {top}  score={hits[0].score:.3f}")
    print(f"\n{passed}/{len(CASES)} queries found the expected article first")


if __name__ == "__main__":
    asyncio.run(main())
