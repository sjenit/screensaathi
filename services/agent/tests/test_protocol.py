import json

import pytest
from pydantic import ValidationError

from app.protocol import (
    SERVER_ADAPTER,
    CommandMsg,
    CommandResultMsg,
    ConsentRequestMsg,
    ExecuteCmd,
    HighlightCmd,
    PageMapMsg,
    ServiceRequestDraft,
    StartMsg,
    TypeStep,
    dump_server_message,
    parse_client_message,
)


def test_parses_every_client_message(customer_page) -> None:
    page = customer_page.model_dump()
    raw = [
        {"type": "start", "product": "ERPNext", "page": page},
        {"type": "page_map", "page": page, "reason": "navigation"},
        {"type": "frame", "jpeg_b64": "AAAA", "url": "http://localhost:8090/desk"},
        {"type": "consent_decision", "action_id": "act-1", "approved": True},
        {
            "type": "command_result",
            "request_id": "req-1",
            "ok": True,
            "results": [{"step": {"op": "type", "element_id": "ss-9", "text": "x"}, "ok": True}],
            "page": page,
        },
        {"type": "metric", "name": "response_latency_ms", "value": 812.5, "at": 1234.56},
        {"type": "end"},
    ]
    parsed = [parse_client_message(json.dumps(m)) for m in raw]
    assert isinstance(parsed[0], StartMsg)
    assert parsed[0].page == customer_page
    assert isinstance(parsed[1], PageMapMsg)
    assert isinstance(parsed[4], CommandResultMsg)
    assert isinstance(parsed[4].results[0].step, TypeStep)
    assert [p.type for p in parsed] == [m["type"] for m in raw]


def test_rejects_unknown_type_and_bad_step() -> None:
    with pytest.raises(ValidationError):
        parse_client_message('{"type": "hello"}')
    with pytest.raises(ValidationError):
        parse_client_message(
            '{"type":"command_result","request_id":"r","ok":true,'
            '"results":[{"step":{"op":"type","element_id":"x"},"ok":true}]}'
        )


def test_server_messages_round_trip_without_nulls() -> None:
    messages = [
        CommandMsg(
            request_id="req-1",
            command=ExecuteCmd(steps=[TypeStep(element_id="ss-9", text="24AAACS1234F1ZY")]),
        ),
        CommandMsg(request_id="req-2", command=HighlightCmd(element_id="ss-3", message="Here")),
        ConsentRequestMsg(
            action_id="act-1",
            kind="service_request",
            summary="Change state",
            request=ServiceRequestDraft(
                category="gst_registration_change", subject="s", details={"new_state": "MH"}
            ),
            expires_on_navigation=False,
        ),
    ]
    for msg in messages:
        text = dump_server_message(msg)
        assert "null" not in text
        assert SERVER_ADAPTER.validate_json(text) == msg
    wire = json.loads(dump_server_message(messages[0]))
    assert wire == {
        "type": "command",
        "request_id": "req-1",
        "command": {
            "kind": "execute",
            "steps": [{"op": "type", "element_id": "ss-9", "text": "24AAACS1234F1ZY"}],
        },
    }
