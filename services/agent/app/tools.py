"""The agent's core tools, bound to one CallSession and one product. Tools return {"error": ...}
instead of raising. A product pack can add its own tools (see app/product.py)."""

import functools
import inspect
import logging
from collections.abc import Awaitable, Callable
from typing import Any, Literal

from pydantic import BaseModel, ValidationError

from app.actions import ActionExecutor
from app.consent import ConsentError
from app.knowledge.chunks import Target
from app.knowledge.retriever import Retriever
from app.page_map import (
    element_targets,
    find_by_label,
    find_element,
    render_page_map,
    unknown_ids,
)
from app.product import HANDOFF_CATEGORY, ProductPack
from app.protocol import (
    STEP_ADAPTER,
    ConsentRequestMsg,
    HighlightCmd,
    Priority,
    ReadPageCmd,
    SelectStep,
    ServiceRequestDraft,
    SourcesMsg,
    Step,
    TypeStep,
)
from app.session import CallSession
from app.toolkit import ToolResult, activity
from app.validators import clean_typed_value, details_problem, typed_value_problem

log = logging.getLogger(__name__)
DOC_TEXT_CHARS = 900
ASK_TO_DO = "Shall I do it?"
ASK_TO_FILE = "Shall I file this request?"
ASK_TO_HAND_OFF = "Shall I connect you to our team? They will call you back."


# Tooltip text for the server's own highlight, by the customer's current language.
LOOK_HERE = {
    "Gujarati": "અહીં જુઓ",
    "Hindi": "यहाँ देखिए",
    "Hinglish": "Yahan dekhiye",
    "English": "Look here",
}


def misheard(problem: str) -> ToolResult:
    """Tool error for a value that fails its check: never save it, ask again."""
    return {
        "error": f"{problem}. Do not save it. Ask the customer to say it again "
        "slowly, character by character."
    }


class StepSpec(BaseModel):
    """One page step. 'type' needs text, 'select' needs value, 'check' needs checked."""

    op: Literal["click", "type", "select", "check"]
    element_id: str
    text: str | None = None
    value: str | None = None
    checked: bool | None = None


def _entered_value(step: Step) -> str | None:
    """The text a step types or the option it selects (what the customer must hear)."""
    if isinstance(step, TypeStep):
        return step.text
    if isinstance(step, SelectStep):
        return step.value
    return None


class AgentTools:
    def __init__(
        self,
        session: CallSession,
        executor: ActionExecutor,
        retriever: Retriever,
        pack: ProductPack,
    ) -> None:
        self.session = session
        self._executor = executor
        self._retriever = retriever
        self._pack = pack

    def functions(self) -> list[Callable[..., Awaitable[ToolResult]]]:
        """Core tools, with the product's own tools before the handoff."""
        return [
            self.read_screen,
            self.search_docs,
            self.highlight,
            self.propose_page_action,
            _with_choices(self.propose_service_request, "category", self._pack.categories),
            self.confirm_action,
            self.cancel_action,
            *self._pack.tools(self.session),
            self.handoff_to_human,
        ]

    # --- seeing and grounding ------------------------------------------------

    @activity("Reading your screen")
    async def read_screen(self) -> ToolResult:
        """Read the customer's current page: URL, title, headings, open menus and every visible
        interactive element as 'id | role | label | state | section'. Call this before
        describing the screen or guiding the customer. Never describe the screen without it."""
        if self.session.page is None:
            await self.session.run_command(ReadPageCmd())
        if self.session.page is None:
            return {"error": "The page could not be read. Ask the customer which page they are on."}
        return {"page": render_page_map(self.session.page)}

    @activity("Searching help docs")
    async def search_docs(self, query: str) -> ToolResult:
        """Search the product's help articles. Use for every how-to or product question, and answer
        from the results. The query can be in any language."""
        hits = await self._retriever.search(query, k=3)
        if not hits:
            return {"results": [], "note": "No matching article. Say you are not sure."}
        await self.session.send(SourcesMsg(items=[h.to_source() for h in hits]))
        result: ToolResult = {
            "results": [
                {
                    "source": h.chunk.url,
                    "title": h.to_source().title,
                    "text": h.chunk.body[:DOC_TEXT_CHARS],
                    "score": round(h.score, 3),
                }
                for h in hits
            ]
        }
        suggestion = self._highlight_suggestion(hits[0].chunk.target)
        if suggestion:
            # The server highlights the control itself: the model skipped it in ~1 of 9 live calls.
            suggestion["already_highlighted"] = await self._show(suggestion)
            result["highlight_now"] = suggestion
        return result

    async def _show(self, suggestion: ToolResult) -> bool:
        language = (self.session.languages.current or "English").split(" + ")[0]
        message = f"{LOOK_HERE.get(language, LOOK_HERE['English'])}: {suggestion['label']}"
        reply = await self.session.run_command(
            HighlightCmd(element_id=suggestion["element_id"], message=message)
        )
        return reply.ok

    def _highlight_suggestion(self, target: Target | None) -> ToolResult | None:
        """The live element for the top article's control (or the menu link to its page)."""
        if target is None:
            return None
        page = self.session.page
        element = find_by_label(page, target.label)
        note = "This control is on screen; explain it while the ring shows."
        if element is None and target.page:
            element = find_by_label(page, target.page)
            note = f"'{target.label}' is on the {target.page} page: this menu link leads there."
        if element is None:
            return None
        return {"element_id": element.id, "label": element.label, "note": note}

    # --- guide -----------------------------------------------------------------

    @activity("Highlighting on your screen")
    async def highlight(self, element_id: str, message: str) -> ToolResult:
        """Draw a ring around one element on the customer's page with a short tooltip message
        (in the customer's language). element_id must come from the latest read_screen."""
        if unknown_ids(self.session.page, [element_id]):
            return {"error": f"Unknown element id {element_id!r}. Call read_screen, use its ids."}
        reply = await self.session.run_command(HighlightCmd(element_id=element_id, message=message))
        if not reply.ok:
            return {"error": f"Highlight failed: {reply.error or 'unknown error'}"}
        return {"ok": True, "highlighted": element_id}

    # --- act (consent first) -------------------------------------------------------

    @activity("Preparing an action for your approval")
    async def propose_page_action(self, summary: str, steps: list[StepSpec]) -> ToolResult:
        """Propose clicks / typing / selections on the customer's page. Nothing runs now: the
        customer must approve. summary = one short sentence in the customer's language saying
        exactly what will be done. steps = ordered list; 'type' replaces the field's value.
        Every element_id must come from the latest read_screen."""
        page = self.session.page
        if page is None:
            return {"error": "No page map yet. Call read_screen first."}
        try:
            parsed: list[Step] = [
                STEP_ADAPTER.validate_python(s.model_dump(exclude_none=True)) for s in steps
            ]
        except ValidationError as exc:
            return {
                "error": f"Invalid steps: {exc.errors()[0]['msg']}. type needs text, "
                "select needs value, check needs checked."
            }
        if not parsed:
            return {"error": "No steps given."}
        missing = unknown_ids(page, [s.element_id for s in parsed])
        if missing:
            return {"error": f"Unknown element ids {missing}. Call read_screen and use its ids."}
        checks = self._pack.field_checks
        for i, step in enumerate(parsed):
            element = find_element(page, step.element_id)
            if element and step.op == "type":
                step = parsed[i] = step.model_copy(
                    update={"text": clean_typed_value(checks, element, step.text)}
                )
                if problem := typed_value_problem(checks, element, step.text):
                    return misheard(problem)
        await self.session.supersede_pending()
        targets = element_targets(page, [s.element_id for s in parsed])
        proposal = self.session.consent.propose_steps(summary, parsed, page.url, targets)
        await self.session.send(
            ConsentRequestMsg(
                action_id=proposal.action_id,
                kind="page_steps",
                summary=summary,
                steps=parsed,
                expires_on_navigation=True,
            )
        )
        values = [
            f"{targets[s.element_id][1]}: {value}" for s in parsed if (value := _entered_value(s))
        ]
        return self._awaiting(proposal.action_id, ASK_TO_DO, values)

    @activity("Preparing a service request for your approval")
    async def propose_service_request(
        self,
        category: str,
        subject: str,
        details: dict[str, str],
        priority: Priority = "normal",
    ) -> ToolResult:
        """Propose filing a request for the product's staff (for changes the customer cannot
        make on screen). First collect every detail staff need in this call. details = field ->
        value, e.g. {"reason": "...", "effective_date": "...", "contact": "..."}. Nothing is
        filed until the customer approves."""
        if category not in self._pack.categories:
            return {"error": f"Unknown category {category!r}. Use one of {self._pack.categories}."}
        if problem := details_problem(self._pack.field_checks, details):
            return misheard(problem)
        draft = ServiceRequestDraft(
            category=category, subject=subject, details=details, priority=priority
        )
        action_id = await self._propose_request(draft)
        return self._awaiting(action_id, ASK_TO_FILE, [])

    async def _propose_request(self, draft: ServiceRequestDraft) -> str:
        await self.session.supersede_pending()
        proposal = self.session.consent.propose_request(draft.subject, draft)
        await self.session.send(
            ConsentRequestMsg(
                action_id=proposal.action_id,
                kind="service_request",
                summary=draft.subject,
                request=draft,
                expires_on_navigation=False,
            )
        )
        return proposal.action_id

    @activity("Checking your approval")
    async def confirm_action(self, action_id: str) -> ToolResult:
        """Run a proposed action after the customer clearly said yes to your read-back. The
        server checks their actual words; if there is no spoken yes it refuses."""
        consent = self.session.consent
        try:
            proposal = consent.get(action_id)
        except ConsentError as exc:
            return {"error": str(exc)}
        await self.session.expire_stale_proposals()
        if proposal.status == "pending":
            decision = consent.voice_decision(action_id, self.session.user_utterances)
            if decision is None:
                await self.session.wait_for_user_final()
                decision = consent.voice_decision(action_id, self.session.user_utterances)
            if proposal.status == "pending":  # the button may have resolved it meanwhile
                if decision is None:
                    return {
                        "error": "No spoken yes from the customer after your read-back. Ask "
                        "'Shall I do it?' and wait, or they can press 'Do it for me'.",
                        "status": "awaiting_consent",
                    }
                verdict, said = decision
                if verdict == "no":
                    await self.session.resolve(lambda: consent.decline(action_id, "voice", said))
                    return {"status": "declined", "note": "Customer said no. Do not run it."}
                await self.session.resolve(lambda: consent.approve(action_id, "voice", said))
        if proposal.status != "approved":
            return {"error": f"Action is {proposal.status}. Do not run it; propose it again."}
        return await self._executor.execute(proposal)

    @activity("Cancelling the action")
    async def cancel_action(self, action_id: str) -> ToolResult:
        """Cancel a proposed action (the customer said no or changed their mind)."""
        evidence = self.session.user_utterances[-1].text if self.session.user_utterances else None
        consent = self.session.consent
        try:
            proposal = consent.get(action_id)
        except ConsentError as exc:
            return {"error": str(exc)}
        await self.session.resolve(lambda: consent.cancel(action_id, "voice", evidence))
        return {"status": proposal.status}

    # --- hand off -------------------------------------------------------------------

    @activity("Preparing a handoff for your approval")
    async def handoff_to_human(self, reason: str, summary: str) -> ToolResult:
        """Propose handing the call to a human (refunds, payment disputes, angry customer, legal
        issues, or anything you cannot solve): a high-priority ticket so the team calls back.
        summary = what the customer needs and what was tried. Nothing is filed until the
        customer approves."""
        draft = ServiceRequestDraft(
            category=HANDOFF_CATEGORY,
            subject=f"Handoff: {reason}"[:120],
            details={"reason": reason, "summary": summary, "handoff": "true"},
            priority="high",
        )
        action_id = await self._propose_request(draft)
        return self._awaiting(action_id, ASK_TO_HAND_OFF, [])

    def _awaiting(self, action_id: str, question: str, values: list[str]) -> ToolResult:
        """Tool result for a new proposal: what the model must say before it may confirm."""
        codes = self._pack.prompt.spoken_codes
        read_back = (
            f"Read back each of these values exactly, slowly; spell {codes} in small "
            f"character groups: {'; '.join(values)}. "
            if values
            else ""
        )
        return {
            "action_id": action_id,
            "status": "awaiting_consent - read back the summary and ask yes/no",
            "next": f"Say the summary in one short sentence. {read_back}Ask '{question}' in "
            "the customer's language, then wait. Call confirm_action only after the customer "
            "says yes; if they say no, call cancel_action.",
        }


def _with_choices(
    tool: Callable[..., Awaitable[ToolResult]], param: str, choices: tuple[str, ...]
) -> Callable[..., Awaitable[ToolResult]]:
    """The same tool, with `param` declared as an enum of this product's choices, so the model
    sees them in the tool schema."""

    @functools.wraps(tool)
    async def wrapper(*args: Any, **kwargs: Any) -> ToolResult:
        return await tool(*args, **kwargs)

    choice_type = Literal[choices]  # type: ignore[valid-type]
    signature = inspect.signature(tool)
    wrapper.__signature__ = signature.replace(  # type: ignore[attr-defined]
        parameters=[
            p.replace(annotation=choice_type) if p.name == param else p
            for p in signature.parameters.values()
        ]
    )
    wrapper.__annotations__ = {**tool.__annotations__, param: choice_type}
    return wrapper
