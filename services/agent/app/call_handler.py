"""WebSocket /ws/call: one voice call, from 'start' to 'call_summary'."""

from __future__ import annotations

import asyncio
import base64
import binascii
import contextlib
import logging
from typing import Any

from fastapi import WebSocket, WebSocketDisconnect
from pydantic import BaseModel, ValidationError

from app.actions import ActionExecutor
from app.finish import CLIENT_WAIT_SECONDS, finish_call, save_record
from app.live import FrameGate, LiveCall, LiveEventHandler
from app.protocol import (
    CallSummaryMsg,
    CommandResultMsg,
    ConsentDecisionMsg,
    EndMsg,
    ErrorMsg,
    FrameMsg,
    MetricMsg,
    PageMapMsg,
    ReadyMsg,
    StartMsg,
    dump_server_message,
    parse_client_message,
)
from app.reports import fallback_report
from app.services import Services
from app.session import CallSession
from app.tools import AgentTools

log = logging.getLogger(__name__)
START_TIMEOUT_SECONDS = 10.0
ACTION_SETTLE_SECONDS = 3.0  # at call end, how long a running action may take to record its result


class SocketSender:
    """Serialises writes to the socket from several tasks; drops writes once it is closed."""

    def __init__(self, ws: WebSocket) -> None:
        self._ws = ws
        self._lock = asyncio.Lock()
        self.open = True

    async def send(self, msg: BaseModel) -> None:
        await self._write(dump_server_message(msg))

    async def send_audio(self, pcm: bytes) -> None:
        await self._write(pcm)

    async def _write(self, data: str | bytes) -> None:
        if not self.open:
            return
        async with self._lock:
            try:
                if isinstance(data, bytes):
                    await self._ws.send_bytes(data)
                else:
                    await self._ws.send_text(data)
            except (WebSocketDisconnect, RuntimeError):
                self.open = False

    async def close(self) -> None:
        if self.open:
            self.open = False
            with contextlib.suppress(RuntimeError):
                await self._ws.close()


class ClientPump:
    """Reads client frames and routes them. Returns when the client sends 'end'."""

    def __init__(
        self, ws: WebSocket, session: CallSession, executor: ActionExecutor, live: LiveCall
    ) -> None:
        self._ws = ws
        self._session = session
        self._executor = executor
        self._live = live
        self._frames = FrameGate()
        self._tasks: set[asyncio.Task[Any]] = set()

    async def run(self) -> None:
        try:
            while True:
                message = await self._ws.receive()
                if message["type"] == "websocket.disconnect":
                    raise WebSocketDisconnect(message.get("code", 1000))
                if message.get("bytes"):
                    self._live.send_audio(message["bytes"])
                elif message.get("text") and await self._on_text(message["text"]):
                    return
        finally:
            for task in self._tasks:
                task.cancel()

    async def _on_text(self, raw: str) -> bool:
        try:
            msg = parse_client_message(raw)
        except ValidationError as exc:
            error = f"Bad message: {exc.errors()[0]['msg']}"
            await self._session.send(ErrorMsg(message=error, fatal=False))
            return False
        match msg:
            case EndMsg():
                return True
            case PageMapMsg(page=page, reason=reason):
                await self._session.update_page(page, reason)
            case FrameMsg(jpeg_b64=data) if self._frames.allow():
                try:
                    self._live.send_frame(base64.b64decode(data))
                except binascii.Error:
                    log.warning("Dropping undecodable frame")
            case ConsentDecisionMsg(action_id=action_id, approved=approved):
                # Runs as a task: execution waits for a command_result that this loop must read.
                task = asyncio.create_task(self._executor.handle_button(action_id, approved))
                self._tasks.add(task)
                task.add_done_callback(self._tasks.discard)
            case CommandResultMsg():
                await self._session.on_command_result(msg)
            case MetricMsg(name=name, value=value):
                self._session.add_metric(name, value)
        return False


async def _receive_start(ws: WebSocket) -> StartMsg:
    while True:
        msg = parse_client_message(await ws.receive_text())
        if isinstance(msg, StartMsg):
            return msg


async def handle_call(ws: WebSocket, services: Services) -> None:
    await ws.accept()
    out = SocketSender(ws)
    try:
        start = await asyncio.wait_for(_receive_start(ws), START_TIMEOUT_SECONDS)
    except (TimeoutError, ValidationError, WebSocketDisconnect) as exc:
        error = f"Expected a 'start' message ({exc.__class__.__name__})"
        await out.send(ErrorMsg(message=error, fatal=True))
        await out.close()
        return

    product = services.products.find(start.product)
    if product is None:
        served = ", ".join(services.products.names()) or "none"
        error = f"This agent does not serve {start.product!r} (it serves: {served})"
        await out.send(ErrorMsg(message=error, fatal=True))
        await out.close()
        return

    settings, pack = services.settings, product.pack
    session = CallSession(out.send, product=pack.name)
    executor = ActionExecutor(session, pack.tickets, services.store)
    tools = AgentTools(session, executor, product.retriever, pack)
    live = LiveCall(settings, session, tools.functions(), pack)
    await out.send(ReadyMsg(call_id=session.call_id, max_call_seconds=settings.max_call_seconds))
    if start.page:
        await session.update_page(start.page)
    log.info("Call %s started", session.call_id)

    downstream = asyncio.create_task(live.run(LiveEventHandler(session, out.send_audio)))
    upstream = asyncio.create_task(ClientPump(ws, session, executor, live).run())
    timer = asyncio.create_task(asyncio.sleep(settings.max_call_seconds))
    done, pending = await asyncio.wait(
        {downstream, upstream, timer}, return_when=asyncio.FIRST_COMPLETED
    )
    live.close()
    for task in pending:
        task.cancel()
    await asyncio.gather(*pending, return_exceptions=True)

    # Not fatal: a fatal error makes the client hang up before the call_summary that follows.
    if timer in done:
        await out.send(ErrorMsg(message="Call time limit reached", fatal=False))
    elif downstream in done and downstream.exception():
        log.error("Live session failed", exc_info=downstream.exception())
        await out.send(ErrorMsg(message="Voice connection lost", fatal=False))
    if upstream in done and (failure := upstream.exception()) is not None:
        if isinstance(failure, WebSocketDisconnect):
            out.open = False  # the client went away
        else:
            log.error("Client pump failed", exc_info=failure)

    session.cancel_commands()
    await executor.settle(ACTION_SETTLE_SECONDS)
    record = session.finalize()
    try:
        await save_record(services.store, record)
    except Exception:
        log.exception("Could not save call %s", record.call_id)
    finishing = services.spawn(finish_call(services.store, services.reporter, record))
    if not out.open:
        return
    try:
        report = await asyncio.wait_for(asyncio.shield(finishing), CLIENT_WAIT_SECONDS)
    except TimeoutError:
        report = fallback_report(record)
    except Exception:
        log.exception("No report for call %s; sending the fallback summary", record.call_id)
        report = fallback_report(record)
    await out.send(
        CallSummaryMsg(
            call_id=session.call_id, summary=report.customer_summary, resolution=report.resolution
        )
    )
    await out.close()
