"""Test doubles: socket sender, ticket desk, test product, embedder, reporter, clock."""

from __future__ import annotations

import hashlib
from pathlib import Path
from typing import Any

from pydantic import BaseModel

from app.knowledge.embedder import EmbedKind
from app.knowledge.retriever import Retriever
from app.product import Product, ProductError, ProductPack, Products, PromptParts
from app.records import CallRecord, CallReport


class FakeClock:
    """Strictly increasing time: every reading is 10 ms after the previous one."""

    def __init__(self, start: float = 1_000.0) -> None:
        self.now = start

    def __call__(self) -> float:
        self.now += 0.01
        return self.now


class FakeSender:
    def __init__(self) -> None:
        self.messages: list[BaseModel] = []
        self.on_command: Any = None  # optional callback(msg) to answer commands

    async def __call__(self, msg: BaseModel) -> None:
        self.messages.append(msg)
        if self.on_command and getattr(msg, "type", None) == "command":
            await self.on_command(msg)

    def of_type(self, kind: str) -> list[Any]:
        return [m for m in self.messages if getattr(m, "type", None) == kind]


class FakeTickets:
    """A product's support backend: records filed requests, or fails like a down API."""

    def __init__(self, fail: bool = False) -> None:
        self.fail = fail
        self.requests: list[dict[str, Any]] = []

    def _check(self) -> None:
        if self.fail:
            raise ProductError("Support API unavailable: ConnectError")

    async def create_support_request(self, **body: Any) -> dict[str, Any]:
        self._check()
        self.requests.append(body)
        return {"id": f"SR-{len(self.requests)}", "status": "open"}


def make_pack(tickets: Any = None, **overrides: Any) -> ProductPack:
    """TestShop: a made-up product with no tools, checks or docs of its own."""
    fields: dict[str, Any] = {
        "id": "testshop",
        "name": "TestShop",
        "prompt": PromptParts(description="an online store for testing"),
        "docs_dir": Path(__file__).parent / "fixtures" / "no-docs",
        "tickets": tickets or FakeTickets(),
        "request_categories": ("address_change", "data_correction"),
    }
    return ProductPack(**{**fields, **overrides})


def make_products(*packs: ProductPack) -> Products:
    """A registry with the given packs (default: TestShop), each with an empty doc index."""
    return Products([Product(p, Retriever(FakeEmbedder(), [])) for p in packs or (make_pack(),)])


VOCAB = ["export", "csv", "invoice", "gstin", "settings", "state", "customer", "item", "paid"]
SYNONYMS = {"निर्यात": "export", "इनवॉइस": "invoice", "जीएसटी": "gstin"}


class FakeEmbedder:
    """Bag-of-words over a tiny vocabulary (with a few Hindi synonyms); counts calls."""

    model = "fake-embed"

    def __init__(self) -> None:
        self.calls: list[tuple[EmbedKind, int]] = []

    async def embed(self, texts: list[str], kind: EmbedKind) -> list[list[float]]:
        self.calls.append((kind, len(texts)))
        return [self._vector(t) for t in texts]

    @staticmethod
    def _vector(text: str) -> list[float]:
        words = [SYNONYMS.get(w, w) for w in text.lower().replace(".", " ").split()]
        vector = [float(sum(w.startswith(v) for w in words)) for v in VOCAB]
        noise = int(hashlib.md5(text.encode()).hexdigest(), 16) % 7 / 1000
        return [*vector, noise]


class FakeReporter:
    def __init__(self, report: CallReport | None = None, error: Exception | None = None) -> None:
        self.report = report or CallReport(customer_summary="Done.", resolution="resolved")
        self.error = error
        self.calls: list[CallRecord] = []

    async def generate(self, call: CallRecord) -> CallReport:
        self.calls.append(call)
        if self.error:
            raise self.error
        return self.report.model_copy(deep=True)
