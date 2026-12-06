"""Bridge between Gemini Live (via ADK run_live) and one CallSession."""

from __future__ import annotations

import time
from collections.abc import Awaitable, Callable
from typing import Any, Literal

from google.adk.agents.live_request_queue import LiveRequestQueue
from google.adk.events import Event
from google.adk.runners import Runner
from google.adk.sessions import InMemorySessionService
from google.genai import types

from app.agent import build_agent, build_run_config
from app.config import Settings
from app.product import ProductPack
from app.protocol import InterruptedMsg, TranscriptMsg, TurnCompleteMsg
from app.session import CallSession

APP_NAME = "screensaathi"
MIC_MIME = "audio/pcm;rate=16000"
# Below the client's own 1.5 s limit: capture time varies, so arrival gaps can be shorter.
FRAME_MIN_INTERVAL_SECONDS = 1.0

SendAudio = Callable[[bytes], Awaitable[None]]


class LiveEventHandler:
    """Turns ADK live events into protocol messages and session updates.

    Partial transcripts carry the cumulative text of the current utterance (the client replaces
    the in-progress line); the final transcript carries the full text with final=true. The time
    of the customer's first partial is passed on with the final, as when they started speaking.
    """

    def __init__(self, session: CallSession, send_audio: SendAudio) -> None:
        self._session = session
        self._send_audio = send_audio
        self._partial = {"user": "", "agent": ""}
        self._user_started_at: float | None = None

    async def handle(self, event: Event) -> None:
        if event.content and event.content.parts:
            for part in event.content.parts:
                blob = part.inline_data
                if blob and blob.data and (blob.mime_type or "").startswith("audio/"):
                    self._session.note_agent_output()
                    await self._send_audio(blob.data)
        if event.input_transcription and event.input_transcription.text:
            await self._transcript("user", event.input_transcription.text, not event.partial)
        if event.output_transcription and event.output_transcription.text:
            self._session.note_agent_output()
            await self._transcript("agent", event.output_transcription.text, not event.partial)
        if event.interrupted:
            self._partial["agent"] = ""
            self._session.note_turn_end()
            await self._session.send(InterruptedMsg())
        if event.turn_complete:
            self._session.note_turn_end()
            await self._session.send(TurnCompleteMsg())

    async def _transcript(self, role: Literal["user", "agent"], text: str, final: bool) -> None:
        if final:
            self._partial[role] = ""
            await self._session.send(TranscriptMsg(role=role, text=text, final=True))
            if role == "user":
                started_at, self._user_started_at = self._user_started_at, None
                await self._session.on_user_final(text, started_at)
            else:
                self._session.on_agent_final(text)
            return
        if role == "user" and not self._partial["user"]:
            self._user_started_at = self._session.clock()
        self._partial[role] += text
        await self._session.send(TranscriptMsg(role=role, text=self._partial[role], final=False))


class FrameGate:
    """Drops screen frames that come faster than one per FRAME_MIN_INTERVAL_SECONDS."""

    def __init__(
        self,
        min_interval: float = FRAME_MIN_INTERVAL_SECONDS,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._min_interval = min_interval
        self._clock = clock
        self._last: float | None = None

    def allow(self) -> bool:
        now = self._clock()
        if self._last is not None and now - self._last < self._min_interval:
            return False
        self._last = now
        return True


class LiveCall:
    """One Gemini Live conversation: the request queue in, the ADK event stream out."""

    def __init__(
        self,
        settings: Settings,
        session: CallSession,
        tools: list[Callable[..., Any]],
        pack: ProductPack,
    ) -> None:
        self._settings = settings
        self._session = session
        self.queue = LiveRequestQueue()
        self._runner = Runner(
            app_name=APP_NAME,
            agent=build_agent(settings, tools, pack),
            session_service=InMemorySessionService(),
        )
        session.inject = self.send_text

    async def run(self, handler: LiveEventHandler) -> None:
        adk_session = await self._runner.session_service.create_session(
            app_name=APP_NAME, user_id=self._session.call_id
        )
        async for event in self._runner.run_live(
            user_id=self._session.call_id,
            session_id=adk_session.id,
            live_request_queue=self.queue,
            run_config=build_run_config(self._settings),
        ):
            await handler.handle(event)

    def send_audio(self, pcm16k: bytes) -> None:
        self.queue.send_realtime(types.Blob(data=pcm16k, mime_type=MIC_MIME))

    def send_frame(self, jpeg: bytes) -> None:
        self.queue.send_realtime(types.Blob(data=jpeg, mime_type="image/jpeg"))

    def send_text(self, text: str) -> None:
        self.queue.send_content(types.Content(role="user", parts=[types.Part(text=text)]))

    def close(self) -> None:
        self.queue.close()
