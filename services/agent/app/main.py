"""FastAPI app: GET /health, WS /ws/call, and the console REST API."""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket
from fastapi.middleware.cors import CORSMiddleware

from app.access import WS_UNAUTHORIZED, token_ok
from app.api import router
from app.call_handler import handle_call
from app.config import Settings, load_settings
from app.knowledge.embedder import GeminiEmbedder
from app.product import Product, ProductPack, build_products, load_packs
from app.reports import GeminiReporter
from app.services import Services
from app.store import create_store

log = logging.getLogger(__name__)


def build_services(settings: Settings) -> Services:
    embedder = GeminiEmbedder(settings.project, settings.live_location, settings.embed_model)
    products = build_products(load_packs(only=settings.products), embedder)

    def find_pack(name: str) -> ProductPack | None:
        product = products.find(name)
        return product.pack if product else None

    return Services(
        settings=settings,
        store=create_store(settings.store, settings.project, settings.firestore_database),
        products=products,
        reporter=GeminiReporter(
            settings.project, settings.text_location, settings.text_model, find_pack
        ),
    )


def create_app(services: Services | None = None, warm_index: bool = True) -> FastAPI:
    """App factory: `uvicorn app.main:create_app --factory`. Tests pass their own services."""
    if services is None:
        logging.basicConfig(
            level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s"
        )
        services = build_services(load_settings())

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        if warm_index:  # embed each product's help docs now, not on the first question
            for product in services.products:
                services.spawn(_warm(product))
        yield
        for task in list(services.background):
            task.cancel()

    app = FastAPI(title="ScreenSaathi agent", lifespan=lifespan)
    app.state.services = services
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(services.settings.allowed_origins),
        allow_origin_regex=services.settings.allowed_origin_regex,
        allow_methods=["GET"],
        allow_headers=["*"],
    )
    app.include_router(router)

    @app.websocket("/ws/call")
    async def call(ws: WebSocket) -> None:
        if not token_ok(services.settings.access_token, ws.query_params.get("token")):
            await ws.close(code=WS_UNAUTHORIZED, reason="Missing or wrong access token")
            return
        await handle_call(ws, services)

    return app


async def _warm(product: Product) -> None:
    """Build the index and make one query, so the first real question pays no setup cost."""
    try:
        await product.retriever.search(product.pack.warm_query)
    except Exception:
        log.exception(
            "Could not build the %s knowledge index; search_docs will retry", product.pack.name
        )
