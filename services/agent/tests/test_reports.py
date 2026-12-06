import asyncio

from app import reports
from app.finish import finish_call, reconcile_resolution
from app.records import CallRecord, CallReport, Friction, TranscriptEntry
from app.reports import call_facts, fallback_report, write_report
from app.store import MemoryStore

from .fakes import FakeReporter


def record(**fields) -> CallRecord:
    return CallRecord(call_id="c1", started_at=1.0, ended_at=2.0, **fields)


async def test_finish_call_saves_report_and_friction() -> None:
    friction = Friction(page="/settings", step="GSTIN", problem="p", suggested_fix="f")
    reporter = FakeReporter(
        CallReport(customer_summary="ठीक है", resolution="resolved", friction=friction)
    )
    store = MemoryStore()
    call = record(languages=["Hindi"])
    report = await finish_call(store, reporter, call)
    assert report.customer_summary == "ठीक है"
    saved = await store.get_call("c1")
    assert saved is not None
    assert saved.resolution == "resolved"
    assert saved.report == report
    [item] = await store.list_friction()
    assert (item["call_id"], item["page"]) == ("c1", "/settings")


async def test_report_falls_back_on_error_and_timeout(monkeypatch) -> None:
    call = record(transcript=[TranscriptEntry(role="user", text="hi", at=1)])
    failed = await write_report(FakeReporter(error=RuntimeError("boom")), call)
    assert failed.resolution == "unknown"  # no evidence: never claim "resolved"

    class Slow:
        async def generate(self, call):
            await asyncio.sleep(5)

    monkeypatch.setattr(reports, "REPORT_TIMEOUT_SECONDS", 0.01)
    assert (await write_report(Slow(), call)).customer_summary


def test_fallback_resolution_follows_facts() -> None:
    assert fallback_report(record()).resolution == "abandoned"
    assert fallback_report(record(handoff={"ticket_id": "1"})).resolution == "handed_off"
    assert fallback_report(record(service_requests=[{"id": "1"}])).resolution == "service_request"


def test_facts_override_model_resolution() -> None:
    assert reconcile_resolution("resolved", record(handoff={"ticket_id": "1"})) == "handed_off"
    assert reconcile_resolution("resolved", record(service_requests=[{}])) == "service_request"
    assert reconcile_resolution("abandoned", record()) == "abandoned"


def test_call_facts_keep_scripts_readable() -> None:
    facts = call_facts(record(transcript=[TranscriptEntry(role="user", text="હા", at=1)]))
    assert "user: હા" in facts


class Timed:
    """The n-th request takes delays[n] seconds, or raises if delays[n] is an exception."""

    def __init__(self, *delays) -> None:
        self.delays = list(delays)
        self.started = 0

    async def generate(self, call):
        delay = self.delays[self.started]
        self.started += 1
        if isinstance(delay, Exception):
            raise delay
        await asyncio.sleep(delay)
        return CallReport(customer_summary=f"after {delay}", resolution="resolved")


async def test_slow_report_is_hedged_with_a_second_request(monkeypatch) -> None:
    monkeypatch.setattr(reports, "HEDGE_AFTER_SECONDS", 0.01)
    slow_first = Timed(5, 0.01)
    report = await write_report(slow_first, record())
    assert (slow_first.started, report.customer_summary) == (2, "after 0.01")


async def test_fast_report_sends_one_request_and_a_failed_hedge_does_not_win(monkeypatch) -> None:
    monkeypatch.setattr(reports, "HEDGE_AFTER_SECONDS", 0.05)
    fast = Timed(0)
    assert (await write_report(fast, record())).customer_summary == "after 0"
    assert fast.started == 1
    monkeypatch.setattr(reports, "HEDGE_AFTER_SECONDS", 0.01)
    hedge_fails = Timed(0.05, RuntimeError("boom"))
    assert (await write_report(hedge_fails, record())).customer_summary == "after 0.05"
