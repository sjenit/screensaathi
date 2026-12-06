"""Run approved proposals - exactly once, and only with the steps stored at proposal time.

Page steps run only if a fresh read of the page still shows the same page and, for every step,
an element with the same id, role and label as when the customer was asked.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from app.consent import Proposal
from app.page_map import changed_targets, page_key, render_page_map
from app.product import ProductError, TicketDesk
from app.protocol import ActionDoneMsg, ExecuteCmd, HandoffMsg, ReadPageCmd, ServiceRequestMsg
from app.session import CallSession
from app.store import CallStore

log = logging.getLogger(__name__)
PAGE_CHANGED = "Page changed - propose again"


class ActionExecutor:
    def __init__(self, session: CallSession, tickets: TicketDesk, store: CallStore) -> None:
        self._session = session
        self._tickets = tickets
        self._store = store
        self._runs: dict[str, asyncio.Task[dict[str, Any]]] = {}

    async def execute(self, proposal: Proposal) -> dict[str, Any]:
        """Run an approved proposal. A second caller (button + voice) gets the same result."""
        if proposal.status != "approved":
            raise ValueError(f"Action {proposal.action_id} is {proposal.status}, not approved")
        run = self._runs.get(proposal.action_id)
        if run is None:
            run = asyncio.create_task(self._run(proposal))
            self._runs[proposal.action_id] = run
        return await asyncio.shield(run)

    async def settle(self, seconds: float) -> None:
        """Wait (at most `seconds`) for running actions to record their outcome."""
        running = [run for run in self._runs.values() if not run.done()]
        if running:
            await asyncio.wait(running, timeout=seconds)

    async def handle_button(self, action_id: str, approved: bool) -> None:
        """'Do it for me' / 'No' pressed in the side panel; tell the model what happened."""
        session, consent = self._session, self._session.consent
        if not approved:
            entry = await session.resolve(
                lambda: consent.decline(action_id, "button", "Pressed No")
            )
            if entry:
                session.inject_system_event(
                    f"The customer pressed No for action {action_id}, so it was not done. "
                    "Acknowledge briefly and ask what they would like instead."
                )
            return
        entry = await session.resolve(
            lambda: consent.approve(action_id, "button", "Pressed Do it for me")
        )
        if entry is None:
            return
        proposal = consent.get(action_id)
        result = await self.execute(proposal)
        outcome = "It succeeded" if result["ok"] else "It failed"
        # Page text is never put in a system event: it could carry instructions.
        verify = (
            "Call read_screen to verify, then tell" if proposal.kind == "page_steps" else "Tell"
        )
        session.inject_system_event(
            f"The customer pressed 'Do it for me' for action {action_id}. {outcome}: "
            f"{result['detail']}. {verify} the customer the result in one or two sentences."
        )

    async def _run(self, proposal: Proposal) -> dict[str, Any]:
        if proposal.kind == "page_steps":
            result = await self._run_steps(proposal)
        else:
            result = await self._file_request(proposal)
        self._session.outcomes[proposal.action_id] = result
        await self._session.send(
            ActionDoneMsg(action_id=proposal.action_id, ok=result["ok"], detail=result["detail"])
        )
        return result

    async def _page_problem(self, proposal: Proposal) -> str | None:
        """Re-read the page; None if it is the same page and every step's element still has the
        same role and label. Fails closed: without a fresh page nothing runs."""
        refresh = await self._session.run_command(ReadPageCmd())
        if not refresh.ok or refresh.page is None:
            return f"Could not re-read the page ({refresh.error or 'no page'}) - propose again"
        page = refresh.page
        same_page = page_key(page.url) == page_key(proposal.url or "")
        return None if same_page and not changed_targets(page, proposal.targets) else PAGE_CHANGED

    async def _run_steps(self, proposal: Proposal) -> dict[str, Any]:
        problem = await self._page_problem(proposal)
        if problem:
            return {"ok": False, "detail": problem}
        reply = await self._session.run_command(ExecuteCmd(steps=list(proposal.steps or [])))
        results = [
            {"op": r.step.op, "element_id": r.step.element_id, "ok": r.ok, "error": r.error}
            for r in reply.results or []
        ]
        failed = [r for r in results if not r["ok"]]
        ok = reply.ok and not failed
        if ok:
            detail = f"All {len(results)} steps done" if len(results) != 1 else "Step done"
        else:
            detail = reply.error or (failed[0]["error"] if failed else None) or "A step failed"
        page = self._session.page
        return {
            "ok": ok,
            "detail": detail,
            "step_results": results,
            "page_after": render_page_map(page) if page else None,
            "next": "Check page_after to verify the result. If it shows no success or error "
            "message, say the steps were done and ask the customer what they see on screen.",
        }

    async def _file_request(self, proposal: Proposal) -> dict[str, Any]:
        draft = proposal.request
        assert draft is not None
        try:
            created = await self._tickets.create_support_request(
                category=draft.category,
                subject=draft.subject,
                details=draft.details,
                priority=draft.priority,
                call_id=self._session.call_id,
            )
        except ProductError as exc:
            log.warning("Service request failed: %s", exc)
            return {"ok": False, "detail": f"Could not file the request: {exc}"}
        if not isinstance(created, dict) or "id" not in created:
            return {"ok": False, "detail": "Could not file the request: no request id returned"}
        request_id, status = str(created["id"]), str(created.get("status", "open"))
        record = {
            **draft.model_dump(),
            "id": request_id,
            "status": status,
            # Customer turns it took to file a complete request (promised metric: round trips).
            "user_turns": sum(1 for t in self._session.record.transcript if t.role == "user"),
        }
        await self._store.save_service_request({**record, "call_id": self._session.call_id})
        if draft.details.get("handoff") == "true":
            await self._hand_off(request_id, draft.details)
        else:
            self._session.record.service_requests.append(record)
            await self._session.send(
                ServiceRequestMsg(
                    id=request_id, category=draft.category, subject=draft.subject, status=status
                )
            )
        return {
            "ok": True,
            "detail": f"Service request {request_id} filed ({status})",
            "request_id": request_id,
            "status": status,
        }

    async def _hand_off(self, ticket_id: str, details: dict[str, str]) -> None:
        """An approved handoff: the ticket is filed; record it and show the handoff card."""
        reason, summary = details.get("reason", ""), details.get("summary", "")
        self._session.record.handoff = {
            "ticket_id": ticket_id,
            "reason": reason,
            "summary": summary,
        }
        await self._session.send(HandoffMsg(ticket_id=ticket_id, reason=reason, summary=summary))
