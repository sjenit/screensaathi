"""Build the per-call ADK agent and the Gemini Live run configuration."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from google.adk.agents import Agent
from google.adk.agents.run_config import RunConfig, StreamingMode
from google.adk.models import Gemini
from google.genai import types

from app.config import Settings
from app.product import ProductPack
from app.prompt import build_instruction


def build_agent(settings: Settings, tools: list[Callable[..., Any]], pack: ProductPack) -> Agent:
    # The live model only works in asia-south1; pin the location here, not via global env.
    model = Gemini(
        model=settings.live_model,
        client_kwargs={
            "vertexai": True,
            "project": settings.project,
            "location": settings.live_location,
        },
    )
    return Agent(
        name="screensaathi",
        model=model,
        instruction=build_instruction(pack),
        tools=list(tools),
    )


def build_run_config(settings: Settings) -> RunConfig:
    speech = None
    if settings.voice_name:
        speech = types.SpeechConfig(
            voice_config=types.VoiceConfig(
                prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=settings.voice_name)
            )
        )
    return RunConfig(
        streaming_mode=StreamingMode.BIDI,
        response_modalities=[types.Modality.AUDIO],
        speech_config=speech,
        input_audio_transcription=types.AudioTranscriptionConfig(),
        output_audio_transcription=types.AudioTranscriptionConfig(),
        # Measured on 4 Dec: median time to first audio 0.68 s tuned vs 0.96 s default.
        realtime_input_config=types.RealtimeInputConfig(
            automatic_activity_detection=types.AutomaticActivityDetection(
                end_of_speech_sensitivity=types.EndSensitivity.END_SENSITIVITY_HIGH,
                silence_duration_ms=settings.vad_silence_ms,
                prefix_padding_ms=100,
            )
        ),
        context_window_compression=types.ContextWindowCompressionConfig(
            sliding_window=types.SlidingWindow()
        ),
        session_resumption=types.SessionResumptionConfig(),
    )
