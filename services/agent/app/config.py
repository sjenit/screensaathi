"""Service settings, read once from environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from typing import Literal, cast

DEFAULT_ORIGINS = ("http://localhost:8090", "http://localhost:5173", "http://127.0.0.1:8090")


def _env(name: str, default: str) -> str:
    value = os.environ.get(name, "").strip()
    return value or default


@dataclass(frozen=True)
class Settings:
    project: str = ""
    live_location: str = "asia-south1"
    live_model: str = "gemini-3.8-live"
    text_model: str = "gemini-3.5-flash"
    text_location: str = "global"
    embed_model: str = "text-multilingual-embedding-002"
    access_token: str = ""
    store: Literal["memory", "firestore"] = "memory"
    firestore_database: str = "(default)"
    max_call_seconds: int = 420
    vad_silence_ms: int = 300
    voice_name: str | None = None
    products: tuple[str, ...] = ()  # pack ids to load; empty = every pack in products/
    allowed_origins: tuple[str, ...] = field(default=DEFAULT_ORIGINS)
    # Regex for origins not listed above (every Chrome extension, any localhost port).
    allowed_origin_regex: str = (
        r"^(chrome-extension://.*|https?://(localhost|127\.0\.0\.1)(:\d+)?)$"
    )


def load_settings() -> Settings:
    store = _env("STORE", "memory")
    if store not in ("memory", "firestore"):
        raise ValueError(f"STORE must be 'memory' or 'firestore', got {store!r}")
    project = _env("PROJECT", _env("GOOGLE_CLOUD_PROJECT", ""))
    if not project:
        raise ValueError("Set GOOGLE_CLOUD_PROJECT (or PROJECT) to your Google Cloud project id")
    origins = tuple(o.strip() for o in _env("ALLOWED_ORIGINS", "").split(",") if o.strip())
    return Settings(
        project=project,
        live_location=_env("LIVE_LOCATION", "asia-south1"),
        live_model=_env("LIVE_MODEL", "gemini-3.8-live"),
        text_model=_env("TEXT_MODEL", "gemini-3.5-flash"),
        text_location=_env("TEXT_LOCATION", "global"),
        embed_model=_env("EMBED_MODEL", "text-multilingual-embedding-002"),
        access_token=_env("ACCESS_TOKEN", ""),
        store=cast(Literal["memory", "firestore"], store),
        firestore_database=_env("FIRESTORE_DATABASE", "(default)"),
        max_call_seconds=int(_env("MAX_CALL_SECONDS", "420")),
        vad_silence_ms=int(_env("VAD_SILENCE_MS", "300")),
        voice_name=os.environ.get("VOICE_NAME") or None,
        products=tuple(p.strip() for p in _env("PRODUCTS", "").split(",") if p.strip()),
        allowed_origins=DEFAULT_ORIGINS + origins,
    )
