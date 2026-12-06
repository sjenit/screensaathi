"""Aggregate call records into the numbers shown on the console page (GET /api/stats)."""

from __future__ import annotations

import math
import statistics
from collections import Counter
from typing import Any

from app.records import CallRecord


def percentile(values: list[float], p: float) -> float | None:
    """Nearest-rank percentile, p in (0, 100] - the same formula as the side panel (latency.ts)."""
    if not values:
        return None
    ordered = sorted(values)
    rank = math.ceil((p / 100) * len(ordered))
    return round(ordered[min(len(ordered), max(1, rank)) - 1], 1)


def _summary(values: list[float]) -> dict[str, float | int | None]:
    return {"median": percentile(values, 50), "p90": percentile(values, 90), "n": len(values)}


def _call_seconds(call: CallRecord) -> float | None:
    return call.ended_at - call.started_at if call.ended_at else None


def aggregate(calls: list[CallRecord]) -> dict[str, Any]:
    response = [v for c in calls for v in c.metrics.get("response_latency_ms", [])]
    interrupt = [v for c in calls for v in c.metrics.get("interrupt_stop_ms", [])]
    resolutions = Counter(c.resolution for c in calls if c.resolution)
    decided = sum(resolutions.values())
    consent_status = Counter(entry.get("status") for c in calls for entry in c.consents)
    language_counts = [len(c.languages) for c in calls if c.languages]
    # Time to resolve: call length of calls that ended with an outcome (answer, request or handoff).
    resolve_seconds = [
        s
        for c in calls
        if c.resolution in ("resolved", "service_request", "handed_off")
        if (s := _call_seconds(c)) is not None
    ]
    request_turns = [
        float(r["user_turns"]) for c in calls for r in c.service_requests if "user_turns" in r
    ]
    return {
        "calls": len(calls),
        "response_latency_ms": _summary(response),
        "interrupt_stop_ms": _summary(interrupt),
        "resolutions": dict(resolutions),
        "resolved_without_human_share": (
            round(resolutions["resolved"] / decided, 3) if decided else None
        ),
        "languages_per_call": (
            round(statistics.mean(language_counts), 2) if language_counts else None
        ),
        "languages": dict(Counter(lang for c in calls for lang in c.languages)),
        "resolve_seconds": _summary(resolve_seconds),
        "service_requests": sum(len(c.service_requests) for c in calls),
        "user_turns_per_service_request": _summary(request_turns),
        "handoffs": sum(1 for c in calls if c.handoff),
        "consent": {
            "approved": consent_status["approved"],
            "declined": consent_status["declined"],
            "cancelled": consent_status["cancelled"],
            "expired": consent_status["expired"],
        },
    }
