"""Long-lived dependencies shared by every call (built once at startup)."""

from __future__ import annotations

import asyncio
from collections.abc import Coroutine
from dataclasses import dataclass, field
from typing import Any

from app.config import Settings
from app.product import Products
from app.reports import Reporter
from app.store import CallStore


@dataclass
class Services:
    settings: Settings
    store: CallStore
    products: Products  # every product this agent serves, each with its help-doc index
    reporter: Reporter
    background: set[asyncio.Task[Any]] = field(default_factory=set)

    def spawn(self, coro: Coroutine[Any, Any, Any]) -> asyncio.Task[Any]:
        """Run a task that must outlive the request (keeps a reference until it finishes)."""
        task = asyncio.create_task(coro)
        self.background.add(task)
        task.add_done_callback(self.background.discard)
        return task
