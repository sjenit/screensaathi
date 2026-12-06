"""Access-token gate for public deployments."""

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.access import WS_UNAUTHORIZED, bearer, token_ok
from app.config import Settings
from app.main import create_app
from app.records import CallReport
from app.services import Services
from app.store import MemoryStore

from .fakes import FakeReporter, make_products


def test_token_ok_is_open_without_a_configured_token() -> None:
    assert token_ok("", None)
    assert token_ok("s3cret", "s3cret")
    assert not token_ok("s3cret", None)
    assert not token_ok("s3cret", "wrong")


def test_bearer_parsing() -> None:
    assert bearer("Bearer abc") == "abc"
    assert bearer("bearer  abc ") == "abc"
    assert bearer("Basic abc") is None
    assert bearer(None) is None


@pytest.fixture
def gated_client():
    services = Services(
        settings=Settings(access_token="s3cret"),
        store=MemoryStore(),
        products=make_products(),
        reporter=FakeReporter(CallReport(customer_summary="ok", resolution="resolved")),
    )
    with TestClient(create_app(services, warm_index=False)) as client:
        yield client


def test_rest_api_needs_the_token(gated_client) -> None:
    assert gated_client.get("/health").status_code == 200
    assert gated_client.get("/api/stats").status_code == 401
    assert (
        gated_client.get("/api/stats", headers={"Authorization": "Bearer s3cret"}).status_code
        == 200
    )
    assert gated_client.get("/api/calls?token=s3cret").status_code == 200


def test_websocket_without_token_is_closed(gated_client) -> None:
    with (
        pytest.raises(WebSocketDisconnect) as closed,
        gated_client.websocket_connect("/ws/call?product=TestShop") as ws,
    ):
        ws.receive_text()
    assert closed.value.code == WS_UNAUTHORIZED
