"""Drives CallSession + AgentTools with a fake socket, fake tickets and a fake page."""

import asyncio
from typing import Any

from app.actions import ActionExecutor
from app.knowledge.retriever import Retriever
from app.product import ProductPack
from app.protocol import CommandMsg, CommandResultMsg, PageMap, StepResult
from app.session import CallSession
from app.store import MemoryStore
from app.tools import AgentTools

from .fakes import FakeClock, FakeEmbedder, FakeSender, FakeTickets, make_pack


class Harness:
    def __init__(
        self, page: PageMap, tickets: FakeTickets | None = None, pack: ProductPack | None = None
    ) -> None:
        self.sender = FakeSender()
        self.sender.on_command = self._answer
        self.session = CallSession(
            self.sender, clock=FakeClock(), command_timeout=1.0, transcript_wait=0.05
        )
        self.tickets = tickets or FakeTickets()
        self.pack = pack or make_pack(self.tickets)
        self.store = MemoryStore()
        self.executor = ActionExecutor(self.session, self.pack.tickets, self.store)
        self.injected: list[str] = []
        self.session.inject = self.injected.append
        self.page = page
        self.answer_commands = True
        self.hold_execute = False  # leave execute commands unanswered (the page never replies)
        self.execute_sent = asyncio.Event()
        self.tools = AgentTools(
            self.session, self.executor, Retriever(FakeEmbedder(), chunks=[]), self.pack
        )

    async def _answer(self, msg: CommandMsg) -> None:
        if msg.command.kind == "execute":
            self.execute_sent.set()
        if not self.answer_commands or (self.hold_execute and msg.command.kind == "execute"):
            return
        steps = getattr(msg.command, "steps", [])
        reply = CommandResultMsg(
            type="command_result",
            request_id=msg.request_id,
            ok=True,
            results=[StepResult(step=s, ok=True) for s in steps],
            page=self.page,
        )
        asyncio.get_running_loop().call_soon(
            lambda: asyncio.ensure_future(self.session.on_command_result(reply))
        )

    def executes(self) -> list[Any]:
        return self.commands("execute")

    def commands(self, kind: str) -> list[Any]:
        return [m.command for m in self.sender.of_type("command") if m.command.kind == kind]

    def read_back(self) -> None:
        """The agent reads the proposal back and its turn ends."""
        self.session.note_agent_output()
        self.session.note_turn_end()

    def tool(self, name: str) -> Any:
        """A tool by name, including the product pack's own tools."""
        return next(fn for fn in self.tools.functions() if fn.__name__ == name)
