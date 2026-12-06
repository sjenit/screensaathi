"""Helpers for agent tools, shared by the core tools and by product packs' own tools.

A tool is an async method on an object with a `session` (CallSession). Wrap it in @activity so
the side panel shows what the agent is doing and the call record times it. Tools return
{"error": ...} instead of raising.
"""

from __future__ import annotations

import functools
import logging
from collections.abc import Awaitable, Callable
from typing import Any

from app.protocol import ToolMsg

log = logging.getLogger(__name__)
MAX_RECORDS = 10

ToolResult = dict[str, Any]


def activity(label: str) -> Callable[[Callable[..., Awaitable[ToolResult]]], Any]:
    """Emit 'tool' started/done/error messages around a tool and record its duration."""

    def decorate(fn: Callable[..., Awaitable[ToolResult]]) -> Any:
        @functools.wraps(fn)
        async def wrapper(self: Any, *args: Any, **kwargs: Any) -> ToolResult:
            session = self.session
            started = session.clock()
            await session.send(ToolMsg(name=fn.__name__, status="started", label=label))
            try:
                result = await fn(self, *args, **kwargs)
            except Exception as exc:
                log.exception("Tool %s failed", fn.__name__)
                result = {"error": f"{fn.__name__} failed: {exc.__class__.__name__}"}
            ok = "error" not in result
            status = "done" if ok else "error"
            await session.send(ToolMsg(name=fn.__name__, status=status, label=label))
            session.add_tool_event(fn.__name__, ok, started)
            return result

        return wrapper

    return decorate


def trim(data: Any) -> Any:
    """Keep tool results small: at most MAX_RECORDS items per list."""
    if isinstance(data, list):
        return [trim(item) for item in data[:MAX_RECORDS]]
    if isinstance(data, dict):
        return {key: trim(value) for key, value in data.items()}
    return data
