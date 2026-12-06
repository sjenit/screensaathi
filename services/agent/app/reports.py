"""After a call: one Gemini text call writes the customer summary and the friction report."""

from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import Callable
from typing import Protocol

from google import genai
from google.genai import types

from app.product import ProductPack
from app.records import CallRecord, CallReport, Resolution

log = logging.getLogger(__name__)
REPORT_TIMEOUT_SECONDS = 60.0  # hard cap; the client only waits for it briefly (finish.py)
# Most reports take 2-4 s, but some take 25 s+. A second identical request after this delay
# usually wins, so the customer sees the real summary instead of the fallback.
HEDGE_AFTER_SECONDS = 6.0
MAX_TRANSCRIPT_LINES = 120

PROMPT = """You review one support call between ScreenSaathi (a voice agent) and a customer of
{about}. Return JSON only.

- customer_summary: 2-3 short sentences for the customer about what was done and what happens
  next. Write it in {language}{script_hint}.
- resolution: "resolved" if the customer's need was met in the call, "service_request" if a
  request was filed for staff, "handed_off" if passed to a human, "abandoned" if the call ended
  before anything useful happened.
- friction: where the customer got stuck in the product - page (URL path), step, problem, and
  a concrete suggested_fix for the product team. null if there was no product friction.
- topics: 1-4 short English tags, e.g. {topics}.

Facts about the call (JSON):
{facts}
"""

SCRIPT_HINTS = {
    "Hindi": " (Devanagari script)",
    "Gujarati": " (Gujarati script)",
    "Hinglish": " (Hindi in Latin script)",
}


class Reporter(Protocol):
    async def generate(self, call: CallRecord) -> CallReport: ...


def main_language(call: CallRecord) -> str:
    return call.languages[0] if call.languages else "English"


def call_facts(call: CallRecord) -> str:
    transcript = [f"{t.role}: {t.text}" for t in call.transcript][-MAX_TRANSCRIPT_LINES:]
    facts = {
        "transcript": transcript,
        "pages_visited": [p.get("url") for p in call.pages],
        "proposed_actions": call.actions,
        "consent_decisions": call.consents,
        "service_requests": call.service_requests,
        "handoff": call.handoff,
        "languages": call.languages,
    }
    return json.dumps(facts, ensure_ascii=False, default=str)


def fallback_resolution(call: CallRecord) -> Resolution:
    if call.handoff:
        return "handed_off"
    if call.service_requests:
        return "service_request"
    if any(t.role == "user" for t in call.transcript):
        return "unknown"  # the customer spoke, but there is no evidence either way
    return "abandoned"


def fallback_report(call: CallRecord) -> CallReport:
    """Used when the model call fails or is too slow: plain facts, no friction analysis."""
    resolution = fallback_resolution(call)
    text = {
        "handed_off": "Your call was passed to our support team. They will contact you soon.",
        "service_request": "We filed your request with our support team. They will update you.",
        "unknown": f"Thanks for calling {call.product or 'our'} support. Please call again if you "
        "still need help.",
        "abandoned": "The call ended before we could help. Please call again anytime.",
    }[resolution]
    return CallReport(customer_summary=text, resolution=resolution)


def product_context(pack: ProductPack | None, name: str) -> tuple[str, str]:
    """(what the product is, example topic tags) for the report prompt."""
    about = f"{pack.name}, {pack.prompt.description}" if pack else (name or "a web product")
    examples = (pack.report_topics if pack else ()) or ("update settings", "export data")
    return about, ", ".join(f'"{t}"' for t in examples)


class GeminiReporter:
    def __init__(
        self,
        project: str,
        location: str,
        model: str,
        find_pack: Callable[[str], ProductPack | None] = lambda name: None,
    ) -> None:
        self._model = model
        self._find_pack = find_pack
        # Retries ride out short 429s on the shared quota; write_report caps the total time.
        retry = types.HttpRetryOptions(attempts=4, initial_delay=0.5, max_delay=2.0)
        self._client = genai.Client(
            vertexai=True,
            project=project,
            location=location,
            http_options=types.HttpOptions(retry_options=retry),
        )

    async def generate(self, call: CallRecord) -> CallReport:
        language = main_language(call)
        about, topics = product_context(self._find_pack(call.product), call.product)
        prompt = PROMPT.format(
            about=about,
            topics=topics,
            language=language,
            script_hint=SCRIPT_HINTS.get(language, ""),
            facts=call_facts(call),
        )
        response = await self._client.aio.models.generate_content(
            model=self._model,
            contents=prompt,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=CallReport,
                temperature=0.2,
                # MINIMAL: same report quality as LOW, median 2.1 s vs 4.2 s (5 runs each).
                thinking_config=types.ThinkingConfig(thinking_level=types.ThinkingLevel.MINIMAL),
            ),
        )
        return CallReport.model_validate_json(response.text or "{}")


async def hedged_generate(reporter: Reporter, call: CallRecord) -> CallReport:
    """One request, plus a second if the first is slow. The first good answer wins."""
    first = asyncio.create_task(reporter.generate(call))
    done, _ = await asyncio.wait({first}, timeout=HEDGE_AFTER_SECONDS)
    if done:
        return first.result()
    pending = {first, asyncio.create_task(reporter.generate(call))}
    try:
        error: BaseException | None = None
        while pending:
            done, pending = await asyncio.wait(pending, return_when=asyncio.FIRST_COMPLETED)
            for task in done:
                if task.exception() is None:
                    return task.result()
                error = task.exception()
        raise error or RuntimeError("no report")
    finally:
        for task in pending:
            task.cancel()


async def write_report(reporter: Reporter, call: CallRecord) -> CallReport:
    """Report from the model, or the fallback if it fails or takes too long."""
    try:
        return await asyncio.wait_for(hedged_generate(reporter, call), REPORT_TIMEOUT_SECONDS)
    except Exception:
        log.exception("Report generation failed for call %s; using fallback", call.call_id)
        return fallback_report(call)
