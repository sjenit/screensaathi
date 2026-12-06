"""Typed call record persisted per call (and served by the REST API)."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

# "unknown": only from the fallback report, when the customer spoke but the model gave no verdict.
Resolution = Literal["resolved", "service_request", "handed_off", "abandoned", "unknown"]


class TranscriptEntry(BaseModel):
    role: Literal["user", "agent", "system"]
    text: str
    at: float
    language: str | None = None


class ToolEvent(BaseModel):
    name: str
    ok: bool
    duration_ms: float
    at: float


class Friction(BaseModel):
    page: str
    step: str
    problem: str
    suggested_fix: str


class CallReport(BaseModel):
    customer_summary: str
    resolution: Resolution
    friction: Friction | None = None
    topics: list[str] = Field(default_factory=list)


class CallRecord(BaseModel):
    call_id: str
    product: str = ""
    started_at: float
    ended_at: float | None = None
    transcript: list[TranscriptEntry] = Field(default_factory=list)
    metrics: dict[str, list[float]] = Field(default_factory=dict)
    tool_events: list[ToolEvent] = Field(default_factory=list)
    pages: list[dict[str, Any]] = Field(default_factory=list)
    actions: list[dict[str, Any]] = Field(default_factory=list)
    consents: list[dict[str, Any]] = Field(default_factory=list)
    languages: list[str] = Field(default_factory=list)
    service_requests: list[dict[str, Any]] = Field(default_factory=list)
    handoff: dict[str, Any] | None = None
    resolution: Resolution | None = None
    report: CallReport | None = None
