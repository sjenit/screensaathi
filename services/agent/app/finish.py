"""End of call: save the record, write the report, save the friction report.

finish_call runs as a background task. The socket handler waits for it at most
CLIENT_WAIT_SECONDS (the extension waits about 18 s after 'end'); if the model is slower, the
customer gets the plain fallback summary and the real report is still saved when it is ready.
"""

from __future__ import annotations

import logging

from app.records import CallRecord, CallReport, Resolution
from app.reports import Reporter, write_report
from app.store import CallStore

log = logging.getLogger(__name__)
CLIENT_WAIT_SECONDS = 15.0  # report median ~2-4 s; first call after start up to ~12 s


def reconcile_resolution(reported: Resolution, record: CallRecord) -> Resolution:
    """Facts beat the model: a handoff or a filed request decides the resolution."""
    if record.handoff:
        return "handed_off"
    if record.service_requests and reported == "resolved":
        return "service_request"
    return reported


async def save_record(store: CallStore, record: CallRecord) -> None:
    await store.save_call(record)
    for consent in record.consents:
        await store.save_consent({**consent, "call_id": record.call_id})


async def finish_call(store: CallStore, reporter: Reporter, record: CallRecord) -> CallReport:
    report = await write_report(reporter, record)
    report.resolution = reconcile_resolution(report.resolution, record)
    record.report = report
    record.resolution = report.resolution
    try:
        await store.save_call(record)
        if report.friction:
            await store.save_friction(
                {
                    "call_id": record.call_id,
                    "at": record.ended_at or record.started_at,
                    **report.friction.model_dump(),
                    "topics": report.topics,
                    "languages": record.languages,
                }
            )
    except Exception:  # the customer still gets their summary
        log.exception("Could not save the report of call %s", record.call_id)
    log.info("Call %s finished: %s", record.call_id, report.resolution)
    return report
