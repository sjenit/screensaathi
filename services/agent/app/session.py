"""CallSession: everything one call owns - page map, consent, transcripts, metrics, commands."""

from __future__ import annotations

import asyncio
import logging
import time
import uuid
from collections.abc import Awaitable, Callable

from pydantic import BaseModel

from app.consent import AuditEntry, ConsentError, ConsentManager, Utterance
from app.language import LanguageTracker
from app.page_map import page_key, seeing_label
from app.protocol import (
    Command,
    CommandMsg,
    CommandResultMsg,
    ConsentResolvedMsg,
    PageMap,
    PageMapReason,
    StatusMsg,
)
from app.records import CallRecord, ToolEvent, TranscriptEntry

log = logging.getLogger(__name__)

SendFn = Callable[[BaseModel], Awaitable[None]]
InjectFn = Callable[[str], None]

COMMAND_TIMEOUT_SECONDS = 8.0
TRANSCRIPT_WAIT_SECONDS = 1.5


class CallSession:
    def __init__(
        self,
        send: SendFn,
        *,
        call_id: str | None = None,
        product: str = "",
        clock: Callable[[], float] = time.time,
        command_timeout: float = COMMAND_TIMEOUT_SECONDS,
        transcript_wait: float = TRANSCRIPT_WAIT_SECONDS,
    ) -> None:
        self.call_id = call_id or f"call-{uuid.uuid4().hex[:12]}"
        self.clock = clock
        self.send = send
        self.inject: InjectFn | None = None  # set once the live queue exists
        self.page: PageMap | None = None
        self.consent = ConsentManager(clock)
        self.languages = LanguageTracker()
        self.record = CallRecord(call_id=self.call_id, product=product, started_at=clock())
        self.user_utterances: list[Utterance] = []
        self.command_timeout = command_timeout
        self.transcript_wait = transcript_wait
        self._final_arrived = asyncio.Event()
        self._commands: dict[str, asyncio.Future[CommandResultMsg]] = {}
        self.outcomes: dict[str, dict] = {}  # action_id -> execution result

    # --- page --------------------------------------------------------------

    async def update_page(self, page: PageMap, reason: PageMapReason | None = None) -> None:
        """New page map from the client. Expires pending page actions on a new URL or a reload."""
        previous = self.page
        self.page = page
        reloaded = reason == "load"
        if previous and (reloaded or page_key(previous.url) != page_key(page.url)):
            for entry in self.consent.expire_for_page(page.url, reloaded):
                await self.publish_consent(entry)
        if previous is None or previous.title != page.title or previous.url != page.url:
            self.record.pages.append({"url": page.url, "title": page.title, "at": self.clock()})
            await self.send(StatusMsg(seeing=seeing_label(page), language=self.languages.current))

    # --- transcripts ---------------------------------------------------------

    async def on_user_final(self, text: str, started_at: float | None = None) -> None:
        """A final customer transcript; started_at = when its first partial arrived, if known."""
        text = text.strip()
        if not text:
            return
        now = self.clock()
        self.user_utterances.append(Utterance(text, now, started_at))
        changed = self.languages.observe(text)
        self.record.transcript.append(
            TranscriptEntry(role="user", text=text, at=now, language=self.languages.current)
        )
        self._final_arrived.set()
        self._final_arrived = asyncio.Event()
        if changed:
            seeing = seeing_label(self.page) if self.page else None
            await self.send(StatusMsg(seeing=seeing, language=changed))
        await self._decline_on_spoken_no()

    def on_agent_final(self, text: str) -> None:
        if text.strip():
            self.record.transcript.append(
                TranscriptEntry(role="agent", text=text.strip(), at=self.clock())
            )

    def note_agent_output(self) -> None:
        self.consent.note_agent_output()

    def note_turn_end(self) -> None:
        self.consent.note_readback_done()

    async def wait_for_user_final(self) -> bool:
        """Wait up to transcript_wait seconds for the next final user transcript."""
        try:
            await asyncio.wait_for(self._final_arrived.wait(), self.transcript_wait)
            return True
        except TimeoutError:
            return False

    async def _decline_on_spoken_no(self) -> None:
        """A spoken 'no' after the read-back declines the proposal, whatever the model does."""
        await self.expire_stale_proposals()
        for proposal in self.consent.pending():
            decision = self.consent.voice_decision(proposal.action_id, self.user_utterances)
            if decision and decision[0] == "no":
                await self.publish_consent(
                    self.consent.decline(proposal.action_id, "voice", decision[1])
                )

    # --- consent -------------------------------------------------------------

    async def publish_consent(self, entry: AuditEntry) -> None:
        self.record.consents.append(entry.to_record())
        await self.send(
            ConsentResolvedMsg(
                action_id=entry.action_id,
                status=entry.status,
                via=entry.via,
                evidence=entry.evidence,
            )
        )

    async def expire_stale_proposals(self) -> None:
        for entry in self.consent.expire_stale():
            await self.publish_consent(entry)

    async def supersede_pending(self) -> None:
        """Cancel every pending proposal before a new one is offered."""
        for entry in self.consent.supersede_pending():
            await self.publish_consent(entry)

    async def resolve(self, transition: Callable[[], AuditEntry]) -> AuditEntry | None:
        """Expire timed-out proposals, then run a consent transition and publish it.
        Returns None if the action was not pending (or the evidence was already used)."""
        await self.expire_stale_proposals()
        try:
            entry = transition()
        except ConsentError as exc:
            log.info("Consent transition skipped: %s", exc)
            return None
        await self.publish_consent(entry)
        return entry

    def inject_system_event(self, text: str) -> None:
        """Tell the model about something it did not hear (button press, action result)."""
        self.record.transcript.append(TranscriptEntry(role="system", text=text, at=self.clock()))
        if self.inject:
            self.inject(f"[SYSTEM EVENT] {text}")

    # --- client commands -----------------------------------------------------

    async def run_command(self, command: Command) -> CommandResultMsg:
        """Send a command to the extension and wait for its command_result."""
        request_id = f"req-{uuid.uuid4().hex[:10]}"
        future: asyncio.Future[CommandResultMsg] = asyncio.get_running_loop().create_future()
        self._commands[request_id] = future
        try:
            await self.send(CommandMsg(request_id=request_id, command=command))
            return await asyncio.wait_for(future, self.command_timeout)
        except TimeoutError:
            return _failed(request_id, "No reply from page")
        except asyncio.CancelledError:
            if (task := asyncio.current_task()) and task.cancelling():
                raise  # this task itself is being cancelled
            return _failed(request_id, "Call ended before the result was known")
        finally:
            self._commands.pop(request_id, None)

    async def on_command_result(self, msg: CommandResultMsg) -> None:
        if msg.page:
            await self.update_page(msg.page)
        future = self._commands.get(msg.request_id)
        if future and not future.done():
            future.set_result(msg)

    # --- bookkeeping -----------------------------------------------------------

    def add_metric(self, name: str, value: float) -> None:
        self.record.metrics.setdefault(name, []).append(value)

    def add_tool_event(self, name: str, ok: bool, started: float) -> None:
        now = self.clock()
        self.record.tool_events.append(
            ToolEvent(name=name, ok=ok, duration_ms=round((now - started) * 1000, 1), at=now)
        )

    def cancel_commands(self) -> None:
        """The call is over: commands still waiting for the page will never get a reply."""
        for future in self._commands.values():
            future.cancel()

    def finalize(self) -> CallRecord:
        """Snapshot of the call for storage (safe to call more than once)."""
        self.cancel_commands()
        self.record.ended_at = self.record.ended_at or self.clock()
        self.record.languages = self.languages.ranked()
        self.record.actions = [
            {**p.to_record(), "outcome": self.outcomes.get(p.action_id)}
            for p in self.consent.proposals.values()
        ]
        return self.record


def _failed(request_id: str, error: str) -> CommandResultMsg:
    return CommandResultMsg(type="command_result", request_id=request_id, ok=False, error=error)
