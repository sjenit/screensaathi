import pytest
from google.adk.events import Event
from google.genai import types

from app.live import FrameGate, LiveEventHandler
from app.protocol import ServiceRequestDraft
from app.session import CallSession

from .fakes import FakeClock, FakeSender


def event(**fields) -> Event:
    return Event(author="screensaathi", **fields)


async def test_translates_live_events() -> None:
    sender = FakeSender()
    session = CallSession(sender, clock=FakeClock())
    audio: list[bytes] = []

    async def send_audio(chunk: bytes) -> None:
        audio.append(chunk)

    handler = LiveEventHandler(session, send_audio)
    pcm = types.Part(inline_data=types.Blob(data=b"\x01\x02", mime_type="audio/pcm;rate=24000"))
    await handler.handle(event(content=types.Content(role="model", parts=[pcm])))
    await handler.handle(
        event(output_transcription=types.Transcription(text="Aapka "), partial=True)
    )
    await handler.handle(event(output_transcription=types.Transcription(text="GST"), partial=True))
    await handler.handle(
        event(
            output_transcription=types.Transcription(text="Aapka GST", finished=True), partial=False
        )
    )
    await handler.handle(
        event(
            input_transcription=types.Transcription(text="हाँ कर दो", finished=True), partial=False
        )
    )
    await handler.handle(event(interrupted=True))
    await handler.handle(event(turn_complete=True))

    assert audio == [b"\x01\x02"]
    transcripts = [(m.role, m.text, m.final) for m in sender.of_type("transcript")]
    assert transcripts == [
        ("agent", "Aapka ", False),
        ("agent", "Aapka GST", False),  # partials are cumulative
        ("agent", "Aapka GST", True),
        ("user", "हाँ कर दो", True),
    ]
    assert len(sender.of_type("interrupted")) == 1
    assert len(sender.of_type("turn_complete")) == 1
    assert [t.role for t in session.record.transcript] == ["agent", "user"]
    assert session.user_utterances[0].text == "हाँ कर दो"
    assert sender.of_type("status")[-1].language == "Hindi"


def user_said(text: str, final: bool) -> Event:
    return event(input_transcription=types.Transcription(text=text), partial=not final)


def agent_audio() -> Event:
    pcm = types.Part(inline_data=types.Blob(data=b"\x01", mime_type="audio/pcm;rate=24000"))
    return event(content=types.Content(role="model", parts=[pcm]))


async def handler_with_proposal() -> tuple[LiveEventHandler, CallSession, str]:
    session = CallSession(FakeSender(), clock=FakeClock())

    async def send_audio(chunk: bytes) -> None:
        pass

    proposal = session.consent.propose_request(
        "File it", ServiceRequestDraft(category="other", subject="File it", details={})
    )
    return LiveEventHandler(session, send_audio), session, proposal.action_id


async def test_final_transcript_carries_the_time_of_its_first_partial() -> None:
    handler, session, _ = await handler_with_proposal()
    await handler.handle(user_said("haan", final=False))
    started = session.clock.now
    await handler.handle(user_said(" ji", final=False))
    await handler.handle(user_said("haan ji", final=True))
    await handler.handle(user_said("ok", final=True))  # no partials: start unknown
    first, second = session.user_utterances
    assert first.started_at == pytest.approx(started)
    assert second.started_at is None


async def test_request_started_before_readback_is_not_consent() -> None:
    handler, session, action_id = await handler_with_proposal()
    await handler.handle(user_said("file kar do", final=False))  # the request, as it is spoken
    await handler.handle(agent_audio())  # the read-back starts
    await handler.handle(user_said("file kar do", final=True))  # its final lands late
    await handler.handle(event(turn_complete=True))
    assert session.consent.voice_decision(action_id, session.user_utterances) is None
    await handler.handle(user_said("haan", final=False))
    await handler.handle(user_said("haan", final=True))
    decision = session.consent.voice_decision(action_id, session.user_utterances)
    assert decision == ("yes", session.user_utterances[-1])


@pytest.mark.parametrize("turn_end", [{"turn_complete": True}, {"interrupted": True}])
async def test_turn_end_closes_the_readback(turn_end: dict) -> None:
    handler, session, action_id = await handler_with_proposal()
    proposal = session.consent.get(action_id)
    await handler.handle(event(turn_complete=True))  # zero-audio turn end after the tool call
    assert proposal.readback_done_at is None
    await handler.handle(agent_audio())
    await handler.handle(event(**turn_end))
    assert proposal.readback_done_at is not None


def test_frame_gate_drops_frames_faster_than_interval() -> None:
    now = [0.0]
    gate = FrameGate(clock=lambda: now[0])
    assert gate.allow()
    now[0] = 0.5
    assert not gate.allow()
    now[0] = 1.45  # the client's 1.5 s trailing frame, arriving early because of capture jitter
    assert gate.allow()
