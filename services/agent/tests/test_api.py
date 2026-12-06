"""WebSocket protocol and REST endpoints, with Gemini Live replaced by a fake."""

import asyncio
import dataclasses
import json
import logging
import time
from typing import ClassVar

import pytest
from fastapi.testclient import TestClient

from app import call_handler
from app.config import Settings
from app.main import create_app
from app.records import CallRecord, CallReport
from app.services import Services
from app.session import CallSession
from app.store import MemoryStore

from .fakes import FakeClock, FakeReporter, FakeSender, make_products


class FakeLiveCall:
    instances: ClassVar[list["FakeLiveCall"]] = []

    def __init__(self, settings, session, tools, pack) -> None:
        self.audio: list[bytes] = []
        self.frames: list[bytes] = []
        self.texts: list[str] = []
        self.closed = asyncio.Event()
        session.inject = self.send_text
        FakeLiveCall.instances.append(self)

    async def run(self, handler) -> None:
        await self.closed.wait()

    def send_audio(self, pcm: bytes) -> None:
        self.audio.append(pcm)

    def send_frame(self, jpeg: bytes) -> None:
        self.frames.append(jpeg)

    def send_text(self, text: str) -> None:
        self.texts.append(text)

    def close(self) -> None:
        self.closed.set()


def make_services() -> Services:
    return Services(
        settings=Settings(),
        store=MemoryStore(),
        products=make_products(),
        reporter=FakeReporter(CallReport(customer_summary="हो गया", resolution="resolved")),
    )


@pytest.fixture
def app_client(monkeypatch):
    monkeypatch.setattr(call_handler, "LiveCall", FakeLiveCall)
    FakeLiveCall.instances.clear()
    services = make_services()
    with TestClient(create_app(services, warm_index=False)) as client:
        yield client, services


def test_call_over_websocket(app_client, customer_page) -> None:
    client, _ = app_client
    with client.websocket_connect("/ws/call?product=TestShop") as ws:
        ws.send_text(
            json.dumps({"type": "start", "product": "TestShop", "page": customer_page.model_dump()})
        )
        ready = ws.receive_json()
        assert ready["type"] == "ready"
        assert ready["max_call_seconds"] == 420
        assert ws.receive_json() == {"type": "status", "seeing": "Sharma Electricals"}
        ws.send_bytes(b"\0" * 3200)
        ws.send_text(json.dumps({"type": "frame", "jpeg_b64": "/9j/", "url": customer_page.url}))
        ws.send_text(json.dumps({"type": "frame", "jpeg_b64": "/9j/", "url": customer_page.url}))
        ws.send_text(
            json.dumps({"type": "metric", "name": "response_latency_ms", "value": 720, "at": 1})
        )
        ws.send_text('{"type": "nope"}')
        error = ws.receive_json()
        assert (error["type"], error["fatal"]) == ("error", False)
        ws.send_text(json.dumps({"type": "end"}))
        summary = ws.receive_json()
        assert summary == {
            "type": "call_summary",
            "call_id": ready["call_id"],
            "summary": "हो गया",
            "resolution": "resolved",
        }
    live = FakeLiveCall.instances[0]
    assert live.audio == [b"\0" * 3200]
    assert len(live.frames) == 1  # second frame within 1 s dropped

    calls = client.get("/api/calls").json()
    assert [c["call_id"] for c in calls] == [ready["call_id"]]
    one = client.get(f"/api/calls/{ready['call_id']}").json()
    assert one["metrics"] == {"response_latency_ms": [720.0]}
    assert one["report"]["customer_summary"] == "हो गया"
    stats = client.get("/api/stats").json()
    assert stats["calls"] == 1
    assert stats["response_latency_ms"]["median"] == 720
    assert client.get("/api/friction").json() == []
    assert client.get("/api/calls/missing").status_code == 404


def test_disconnect_without_end_still_saves_call(app_client) -> None:
    client, services = app_client
    with client.websocket_connect("/ws/call") as ws:
        ws.send_text(json.dumps({"type": "start", "product": "TestShop"}))
        call_id = ws.receive_json()["call_id"]
        ws.close()  # the client goes away without 'end'
        deadline = time.monotonic() + 2
        while time.monotonic() < deadline and call_id not in services.store.calls:
            time.sleep(0.02)
    assert call_id in services.store.calls


def test_start_must_come_first(app_client) -> None:
    client, _ = app_client
    with client.websocket_connect("/ws/call") as ws:
        ws.send_text('{"type": "end"}')
        ws.send_text('{"bad json')
        message = ws.receive_json()
        assert (message["type"], message["fatal"]) == ("error", True)


def test_health_and_cors(app_client) -> None:
    client, _ = app_client
    assert client.get("/health").json() == {"ok": True}
    origin = "chrome-extension://abcdefghijklmnop"
    response = client.get("/api/stats", headers={"Origin": origin})
    assert response.headers["access-control-allow-origin"] == origin
    other = client.get("/api/stats", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in other.headers


def test_slow_report_sends_fallback_then_saves_real_report(app_client, monkeypatch) -> None:
    client, services = app_client
    monkeypatch.setattr(call_handler, "CLIENT_WAIT_SECONDS", 0.05)

    class SlowReporter:
        async def generate(self, call):
            await asyncio.sleep(0.3)
            return CallReport(customer_summary="late but real", resolution="resolved")

    services.reporter = SlowReporter()
    with client.websocket_connect("/ws/call") as ws:
        ws.send_text(json.dumps({"type": "start", "product": "TestShop"}))
        call_id = ws.receive_json()["call_id"]
        ws.send_text(json.dumps({"type": "end"}))
        summary = ws.receive_json()
        assert summary["type"] == "call_summary"
        assert summary["resolution"] == "abandoned"  # fallback: nothing was said
        deadline = time.monotonic() + 2
        while time.monotonic() < deadline and not services.store.calls[call_id].report:
            time.sleep(0.02)
    assert services.store.calls[call_id].report.customer_summary == "late but real"


def start_call(ws) -> dict:
    ws.send_text(json.dumps({"type": "start", "product": "TestShop"}))
    return ws.receive_json()


def receive_until(ws, kind: str) -> list[dict]:
    messages = [ws.receive_json()]
    while messages[-1]["type"] != kind:
        messages.append(ws.receive_json())
    return messages


def test_stats_cover_every_call_not_just_the_newest_50(app_client) -> None:
    client, services = app_client
    for i in range(80):
        services.store.calls[f"c{i}"] = CallRecord(
            call_id=f"c{i}", started_at=float(i), metrics={"response_latency_ms": [i]}
        )
    assert len(client.get("/api/calls").json()) == 50
    stats = client.get("/api/stats").json()
    assert stats["calls"] == 80
    assert stats["response_latency_ms"]["n"] == 80


def test_time_limit_error_is_not_fatal_so_the_summary_arrives(app_client) -> None:
    client, services = app_client
    services.settings = dataclasses.replace(services.settings, max_call_seconds=0)
    with client.websocket_connect("/ws/call") as ws:
        start_call(ws)
        *_, error, summary = receive_until(ws, "call_summary")
    assert (error["type"], error["message"], error["fatal"]) == (
        "error",
        "Call time limit reached",
        False,
    )
    assert summary["summary"] == "हो गया"


class FailingStore(MemoryStore):
    async def save_call(self, record) -> None:
        raise RuntimeError("firestore unavailable")


def test_store_failure_still_sends_the_summary(app_client) -> None:
    client, services = app_client
    services.store = FailingStore()
    with client.websocket_connect("/ws/call") as ws:
        start_call(ws)
        ws.send_text(json.dumps({"type": "end"}))
        summary = ws.receive_json()
    assert (summary["type"], summary["summary"]) == ("call_summary", "हो गया")


class ScriptedSocket:
    """Just enough of a WebSocket for handle_call: replays client frames, records server ones."""

    def __init__(self, *frames: dict) -> None:
        self.incoming = [json.dumps(frame) for frame in frames]
        self.sent: list[dict] = []

    async def accept(self) -> None:
        pass

    async def receive_text(self) -> str:
        return self.incoming.pop(0)

    async def receive(self) -> dict:
        if not self.incoming:
            await asyncio.Event().wait()  # the client stays connected and silent
        return {"type": "websocket.receive", "text": self.incoming.pop(0)}

    async def send_text(self, data: str) -> None:
        self.sent.append(json.loads(data))

    async def send_bytes(self, data: bytes) -> None:
        pass

    async def close(self) -> None:
        pass


async def test_client_pump_bug_is_logged_and_the_summary_still_sent(
    monkeypatch, customer_page, caplog
) -> None:
    monkeypatch.setattr(call_handler, "LiveCall", FakeLiveCall)
    bad = customer_page.model_copy(update={"url": "http://[bad"})  # urlsplit raises
    ws = ScriptedSocket(
        {"type": "start", "product": "TestShop", "page": customer_page.model_dump()},
        {"type": "page_map", "page": bad.model_dump(), "reason": "navigation"},
    )
    with caplog.at_level(logging.ERROR):
        await asyncio.wait_for(call_handler.handle_call(ws, make_services()), 5)
    assert (ws.sent[-1]["type"], ws.sent[-1]["summary"]) == ("call_summary", "हो गया")
    assert "Client pump failed" in caplog.text


class BrokenLiveCall(FakeLiveCall):
    async def run(self, handler) -> None:
        raise RuntimeError("Live session closed")


async def test_voice_lost_error_is_not_fatal_so_the_summary_arrives(monkeypatch) -> None:
    monkeypatch.setattr(call_handler, "LiveCall", BrokenLiveCall)
    ws = ScriptedSocket({"type": "start", "product": "TestShop"})
    await asyncio.wait_for(call_handler.handle_call(ws, make_services()), 5)
    error, summary = ws.sent[-2:]
    assert (error["message"], error["fatal"]) == ("Voice connection lost", False)
    assert summary["type"] == "call_summary"


async def test_page_reload_reason_reaches_the_session(customer_page) -> None:
    session = CallSession(FakeSender(), clock=FakeClock())
    await session.update_page(customer_page)
    proposal = session.consent.propose_steps("s", [], customer_page.url, {})
    pump = call_handler.ClientPump(ScriptedSocket(), session, executor=None, live=None)
    reload = {"type": "page_map", "page": customer_page.model_dump(), "reason": "load"}
    await pump._on_text(json.dumps(reload))
    assert proposal.status == "expired"
