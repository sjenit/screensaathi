import pytest

from app.records import CallRecord
from app.stats import aggregate, percentile


def call(i: int, **fields) -> CallRecord:
    return CallRecord(call_id=f"c{i}", started_at=float(i), **fields)


def test_aggregate() -> None:
    calls = [
        call(
            1,
            metrics={"response_latency_ms": [600, 800], "interrupt_stop_ms": [150]},
            languages=["Hindi", "English"],
            resolution="resolved",
            consents=[{"status": "approved"}, {"status": "expired"}],
        ),
        call(
            2,
            metrics={"response_latency_ms": [1000]},
            languages=["Gujarati"],
            resolution="service_request",
            service_requests=[{"id": "SR-1"}],
            consents=[{"status": "declined"}],
        ),
        call(3, resolution="handed_off", handoff={"ticket_id": "SR-2"}),
        call(4),
    ]
    stats = aggregate(calls)
    assert stats["calls"] == 4
    assert stats["response_latency_ms"] == {"median": 800, "p90": 1000, "n": 3}
    assert stats["interrupt_stop_ms"]["median"] == 150
    assert stats["resolved_without_human_share"] == round(1 / 3, 3)
    assert stats["languages_per_call"] == 1.5
    assert stats["languages"] == {"Hindi": 1, "English": 1, "Gujarati": 1}
    assert stats["service_requests"] == 1
    assert stats["handoffs"] == 1
    assert stats["consent"] == {"approved": 1, "declined": 1, "cancelled": 0, "expired": 1}


def test_aggregate_empty() -> None:
    stats = aggregate([])
    assert stats["calls"] == 0
    assert stats["response_latency_ms"]["median"] is None
    assert stats["resolved_without_human_share"] is None


@pytest.mark.parametrize(
    ("values", "median", "p90"),
    [
        ([100, 200, 300, 400], 200, 400),  # shared fixture with apps/extension latency.test.ts
        ([640, 710, 820, 1350], 710, 1350),
        ([500, 300], 300, 500),
        (list(range(100, 1001, 100)), 500, 900),
        ([720], 720, 720),
    ],
)
def test_percentiles_use_nearest_rank_like_the_side_panel(values, median, p90) -> None:
    assert (percentile(values, 50), percentile(values, 90)) == (median, p90)
    assert percentile([], 50) is None


def test_resolve_time_and_turns_per_service_request() -> None:
    calls = [
        call(10, ended_at=40.0, resolution="resolved"),
        call(
            20,
            ended_at=80.0,
            resolution="service_request",
            service_requests=[{"id": "SR-1", "user_turns": 4}],
        ),
        call(30, ended_at=31.0, resolution="abandoned"),  # not counted as resolved
        call(50, resolution="resolved"),  # still running: no length yet
    ]
    stats = aggregate(calls)
    assert stats["resolve_seconds"] == {"median": 30.0, "p90": 60.0, "n": 2}
    assert stats["user_turns_per_service_request"] == {"median": 4.0, "p90": 4.0, "n": 1}
