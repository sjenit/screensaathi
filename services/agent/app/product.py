"""The product-pack interface: everything the core needs to know about one customer product.

The core (app/) never imports a product. Each product lives in products/<id>/ as a package with
a `load()` function that returns a ProductPack. The core finds packs at startup (load_packs) and
picks one per call from the product name in the 'start' message.

What a pack supplies and who uses it:
  name, prompt         -> prompt.py writes the agent's instructions
  docs_dir, warm_query -> the knowledge Retriever (search_docs)
  tools                -> extra agent tools, e.g. record lookups in the product's backend
  field_checks         -> validators.py, so a misheard code is caught before consent
  request_categories   -> propose_service_request (the model sees them as an enum)
  tickets              -> actions.py files approved service requests and handoffs here
  report_topics        -> reports.py, as examples for the post-call topic tags
"""

from __future__ import annotations

import importlib
import logging
import pkgutil
from collections.abc import Awaitable, Callable, Iterable, Iterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING, Any, Protocol

from app.knowledge.chunks import load_chunks
from app.knowledge.embedder import Embedder
from app.knowledge.retriever import Retriever
from app.protocol import PageElement

if TYPE_CHECKING:
    from app.session import CallSession

log = logging.getLogger(__name__)
PACKAGE = "products"
CACHE_DIR = Path(__file__).parent / "knowledge" / ".cache"
# Every pack gets this category: handoff_to_human files its tickets under it.
HANDOFF_CATEGORY = "other"

ToolFn = Callable[..., Awaitable[dict[str, Any]]]
ToolFactory = Callable[["CallSession"], list[ToolFn]]


class ProductError(Exception):
    """The product's backend is unreachable or returned an error. Packs raise subclasses."""


class TicketDesk(Protocol):
    """Where approved service requests and handoffs are filed (the product's support backend)."""

    async def create_support_request(
        self,
        *,
        category: str,
        subject: str,
        details: dict[str, str],
        priority: str,
        call_id: str,
    ) -> dict[str, Any]:
        """Returns at least {"id": ...}; "status" is optional. Raises ProductError."""
        ...


@dataclass(frozen=True)
class FieldCheck:
    """A check for one kind of value the customer dictates (a tax ID, an order number).

    Runs on 'type' steps whose field matches is_field, and on service-request details whose
    key matches is_detail. Empty values are never checked.
    """

    name: str
    is_field: Callable[[PageElement], bool]
    is_detail: Callable[[str], bool]
    problem: Callable[[str], str | None]  # why the value is wrong (probably misheard), or None
    clean: Callable[[str], str] = lambda text: text  # normalise before typing, e.g. drop spaces


@dataclass(frozen=True)
class PromptParts:
    """The product's pieces of the agent instructions. Plain text: no template syntax."""

    description: str  # "an online store for handmade goods" (follows "helper for <name>, ")
    speech_rules: tuple[str, ...] = ()  # extra LANGUAGE bullets (how to say amounts, codes)
    spoken_codes: str = "codes and IDs"  # what to read slowly, in small groups
    success_message: str = "a success message"  # what a saved form shows, e.g. '"Saved"'
    staff_only_example: str = ""  # "closing an account, which needs a manager"
    intake_fields: str = ""  # what staff need for such a request: "reason, contact, ..."
    records: tuple[str, ...] = ()  # RECORDS bullets: when to call the pack's lookup tools


def no_tools(session: CallSession) -> list[ToolFn]:
    return []


@dataclass(frozen=True)
class ProductPack:
    id: str  # folder name, e.g. "acme"
    name: str  # as customers and the extension call it, e.g. "Acme"
    prompt: PromptParts
    docs_dir: Path  # markdown help articles (see knowledge/chunks.py for the format)
    tickets: TicketDesk
    request_categories: tuple[str, ...] = ()
    tools: ToolFactory = no_tools
    field_checks: tuple[FieldCheck, ...] = ()
    warm_query: str = "help"  # one search at startup, so the first question is fast
    report_topics: tuple[str, ...] = ()  # example topic tags for the post-call report

    @property
    def categories(self) -> tuple[str, ...]:
        """Service-request categories the model may use; always ends with the handoff one."""
        own = tuple(c for c in self.request_categories if c != HANDOFF_CATEGORY)
        return (*own, HANDOFF_CATEGORY)

    def matches(self, product: str) -> bool:
        wanted = product.strip().casefold()
        return wanted in (self.id.casefold(), self.name.casefold())


@dataclass
class Product:
    """A loaded pack plus what the core built for it at startup."""

    pack: ProductPack
    retriever: Retriever


@dataclass
class Products:
    """Every product this agent serves, found by the name in the 'start' message."""

    entries: list[Product] = field(default_factory=list)

    def find(self, name: str) -> Product | None:
        return next((p for p in self.entries if p.pack.matches(name)), None)

    def names(self) -> list[str]:
        return [p.pack.name for p in self.entries]

    def __iter__(self) -> Iterator[Product]:
        return iter(self.entries)


def build_products(
    packs: Iterable[ProductPack], embedder: Embedder, cache_dir: Path = CACHE_DIR
) -> Products:
    """One help-doc index per pack, each with its own vector cache file."""
    return Products(
        [
            Product(
                pack,
                Retriever(embedder, load_chunks(pack.docs_dir), cache_dir / f"{pack.id}.json"),
            )
            for pack in packs
        ]
    )


def load_packs(package: str = PACKAGE, only: Iterable[str] = ()) -> list[ProductPack]:
    """Import every products/<id>/ package (skipping names starting with '_') and call its
    load(). `only` limits it to the given ids."""
    wanted = {i.strip() for i in only if i.strip()}
    root = importlib.import_module(package)
    packs = []
    for info in pkgutil.iter_modules(root.__path__):
        if not info.ispkg or info.name.startswith("_") or (wanted and info.name not in wanted):
            continue
        pack = importlib.import_module(f"{package}.{info.name}").load()
        if not isinstance(pack, ProductPack):
            raise TypeError(f"{package}.{info.name}.load() must return a ProductPack")
        packs.append(pack)
    if missing := wanted - {p.id for p in packs}:
        raise ValueError(f"No product pack for {sorted(missing)} in {package}/")
    log.info("Product packs: %s", ", ".join(p.name for p in packs) or "none")
    return packs
