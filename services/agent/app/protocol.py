"""Pydantic models for every message in contracts/protocol.md (text frames only)."""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter


class _Model(BaseModel):
    model_config = ConfigDict(extra="ignore")


ElementRole = Literal[
    "button",
    "link",
    "textbox",
    "textarea",
    "select",
    "checkbox",
    "radio",
    "menuitem",
    "tab",
    "combobox",
    "other",
]


class PageElement(_Model):
    id: str
    role: ElementRole
    label: str
    tag: str
    type: str | None = None
    value: str | None = None
    placeholder: str | None = None
    options: list[str] | None = None
    checked: bool | None = None
    disabled: bool | None = None
    required: bool | None = None
    href: str | None = None
    inViewport: bool = True
    section: str | None = None


class PageMap(_Model):
    url: str
    title: str
    headings: list[str] = Field(default_factory=list)
    elements: list[PageElement] = Field(default_factory=list)
    dialogs: list[str] | None = None
    notices: list[str] | None = None
    capturedAt: float = 0


# --- Steps -----------------------------------------------------------------


class ClickStep(_Model):
    op: Literal["click"] = "click"
    element_id: str


class TypeStep(_Model):
    op: Literal["type"] = "type"
    element_id: str
    text: str


class SelectStep(_Model):
    op: Literal["select"] = "select"
    element_id: str
    value: str


class CheckStep(_Model):
    op: Literal["check"] = "check"
    element_id: str
    checked: bool


Step = Annotated[ClickStep | TypeStep | SelectStep | CheckStep, Field(discriminator="op")]
STEP_ADAPTER: TypeAdapter[Step] = TypeAdapter(Step)


class StepResult(_Model):
    step: Step
    ok: bool
    error: str | None = None


class Source(_Model):
    id: str
    title: str
    snippet: str
    url: str | None = None


Priority = Literal["low", "normal", "high"]


class ServiceRequestDraft(_Model):
    category: str  # one of the product pack's categories (app/product.py)
    subject: str
    details: dict[str, str]
    priority: Priority = "normal"


# --- Client -> server ----------------------------------------------------------


class StartMsg(_Model):
    type: Literal["start"]
    product: str
    page: PageMap | None = None
    userAgent: str | None = None


PageMapReason = Literal["load", "navigation", "mutation", "action", "request"]


class PageMapMsg(_Model):
    type: Literal["page_map"]
    page: PageMap
    reason: PageMapReason


class FrameMsg(_Model):
    type: Literal["frame"]
    jpeg_b64: str
    url: str


class ConsentDecisionMsg(_Model):
    type: Literal["consent_decision"]
    action_id: str
    approved: bool


class CommandResultMsg(_Model):
    type: Literal["command_result"]
    request_id: str
    ok: bool
    error: str | None = None
    results: list[StepResult] | None = None
    page: PageMap | None = None


class MetricMsg(_Model):
    type: Literal["metric"]
    name: Literal["response_latency_ms", "interrupt_stop_ms"]
    value: float
    at: float


class EndMsg(_Model):
    type: Literal["end"]


ClientMessage = Annotated[
    StartMsg | PageMapMsg | FrameMsg | ConsentDecisionMsg | CommandResultMsg | MetricMsg | EndMsg,
    Field(discriminator="type"),
]
CLIENT_ADAPTER: TypeAdapter[ClientMessage] = TypeAdapter(ClientMessage)


def parse_client_message(raw: str | bytes) -> ClientMessage:
    return CLIENT_ADAPTER.validate_json(raw)


# --- Commands ------------------------------------------------------------------


class HighlightCmd(_Model):
    kind: Literal["highlight"] = "highlight"
    element_id: str
    message: str


class ClearHighlightCmd(_Model):
    kind: Literal["clear_highlight"] = "clear_highlight"


class ExecuteCmd(_Model):
    kind: Literal["execute"] = "execute"
    steps: list[Step]


class ReadPageCmd(_Model):
    kind: Literal["read_page"] = "read_page"


Command = Annotated[
    HighlightCmd | ClearHighlightCmd | ExecuteCmd | ReadPageCmd, Field(discriminator="kind")
]


# --- Server -> client ----------------------------------------------------------


class ReadyMsg(_Model):
    type: Literal["ready"] = "ready"
    call_id: str
    max_call_seconds: int


class TranscriptMsg(_Model):
    type: Literal["transcript"] = "transcript"
    role: Literal["user", "agent"]
    text: str
    final: bool


class InterruptedMsg(_Model):
    type: Literal["interrupted"] = "interrupted"


class TurnCompleteMsg(_Model):
    type: Literal["turn_complete"] = "turn_complete"


class StatusMsg(_Model):
    type: Literal["status"] = "status"
    seeing: str | None = None
    language: str | None = None


class ToolMsg(_Model):
    type: Literal["tool"] = "tool"
    name: str
    status: Literal["started", "done", "error"]
    label: str


class SourcesMsg(_Model):
    type: Literal["sources"] = "sources"
    items: list[Source]


class CommandMsg(_Model):
    type: Literal["command"] = "command"
    request_id: str
    command: Command


class ConsentRequestMsg(_Model):
    type: Literal["consent_request"] = "consent_request"
    action_id: str
    kind: Literal["page_steps", "service_request"]
    summary: str
    steps: list[Step] | None = None
    request: ServiceRequestDraft | None = None
    expires_on_navigation: bool


ConsentStatus = Literal["approved", "declined", "expired", "cancelled"]
ConsentVia = Literal["button", "voice", "system"]


class ConsentResolvedMsg(_Model):
    type: Literal["consent_resolved"] = "consent_resolved"
    action_id: str
    status: ConsentStatus
    via: ConsentVia
    evidence: str | None = None


class ActionDoneMsg(_Model):
    type: Literal["action_done"] = "action_done"
    action_id: str
    ok: bool
    detail: str


class ServiceRequestMsg(_Model):
    type: Literal["service_request"] = "service_request"
    id: str
    category: str
    subject: str
    status: str


class HandoffMsg(_Model):
    type: Literal["handoff"] = "handoff"
    ticket_id: str
    reason: str
    summary: str


class CallSummaryMsg(_Model):
    type: Literal["call_summary"] = "call_summary"
    call_id: str
    summary: str
    resolution: str


class ErrorMsg(_Model):
    type: Literal["error"] = "error"
    message: str
    fatal: bool


ServerMessage = Annotated[
    ReadyMsg
    | TranscriptMsg
    | InterruptedMsg
    | TurnCompleteMsg
    | StatusMsg
    | ToolMsg
    | SourcesMsg
    | CommandMsg
    | ConsentRequestMsg
    | ConsentResolvedMsg
    | ActionDoneMsg
    | ServiceRequestMsg
    | HandoffMsg
    | CallSummaryMsg
    | ErrorMsg,
    Field(discriminator="type"),
]
SERVER_ADAPTER: TypeAdapter[ServerMessage] = TypeAdapter(ServerMessage)


def dump_server_message(msg: BaseModel) -> str:
    """Serialise a server message as compact JSON, leaving out unset optional fields."""
    return msg.model_dump_json(exclude_none=True)
