"""Consent state machine for proposed actions, with an audit log.

Rules (contracts/protocol.md, "Consent rules"):
- The model only proposes; a proposal runs only after approval while still pending.
- Only one proposal is pending at a time, and it expires PROPOSAL_TTL_SECONDS after it was made.
- Voice approval counts only for a customer utterance that *started* after the agent started
  reading the proposal back. An utterance with no known start time counts only if it arrived
  after the read-back turn ended. This keeps the request itself ("... update kar do"), whose final
  transcript can arrive after the read-back audio, from counting as consent.
- One utterance can approve or decline at most one proposal.
- A page action expires when the page URL changes or the page reloads. Every decision is logged
  with via + evidence.
"""

from __future__ import annotations

import time
import uuid
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from typing import Literal

from app.consent_words import classify
from app.page_map import page_key
from app.protocol import ConsentStatus, ConsentVia, ServiceRequestDraft, Step

PROPOSAL_TTL_SECONDS = 90.0

ProposalKind = Literal["page_steps", "service_request"]
ProposalStatus = Literal["pending", "approved", "declined", "expired", "cancelled"]


class ConsentError(Exception):
    """The action is unknown or no longer pending."""


@dataclass(frozen=True)
class Utterance:
    text: str
    at: float  # when the final transcript arrived
    started_at: float | None = None  # first partial transcript of this utterance, if any


# A spoken utterance (spent once used) or a plain description such as "Pressed No".
Evidence = Utterance | str | None


@dataclass
class Proposal:
    action_id: str
    kind: ProposalKind
    summary: str
    created_at: float
    url: str | None = None
    steps: list[Step] | None = None
    request: ServiceRequestDraft | None = None
    # element_id -> (role, label) at proposal time, re-checked against the page before running.
    targets: dict[str, tuple[str, str]] = field(default_factory=dict)
    status: ProposalStatus = "pending"
    readback_at: float | None = None  # first agent output after the proposal
    readback_done_at: float | None = None  # end of the turn that started the read-back

    def counts_as_answer(self, utterance: Utterance, verdict: Literal["yes", "no"]) -> bool:
        """Was this said in answer to the read-back? A yes must have *started* after the
        read-back began (or, start unknown, arrived after the read-back turn ended). A no only has
        to arrive after the read-back began: honouring a no is always safe."""
        if self.readback_at is None:
            return False
        if verdict == "no":
            return utterance.at > self.readback_at
        if utterance.started_at is not None:
            return utterance.started_at > self.readback_at
        return self.readback_done_at is not None and utterance.at > self.readback_done_at

    def to_record(self) -> dict:
        return {
            "action_id": self.action_id,
            "kind": self.kind,
            "summary": self.summary,
            "created_at": self.created_at,
            "url": self.url,
            "steps": [s.model_dump() for s in self.steps] if self.steps else None,
            "request": self.request.model_dump() if self.request else None,
            "status": self.status,
        }


@dataclass(frozen=True)
class AuditEntry:
    action_id: str
    status: ConsentStatus
    via: ConsentVia
    evidence: str | None
    at: float

    def to_record(self) -> dict:
        return {
            "action_id": self.action_id,
            "status": self.status,
            "via": self.via,
            "evidence": self.evidence,
            "at": self.at,
        }


@dataclass
class ConsentManager:
    clock: Callable[[], float] = time.time
    proposals: dict[str, Proposal] = field(default_factory=dict)
    audit: list[AuditEntry] = field(default_factory=list)
    _spent: set[Utterance] = field(default_factory=set)  # utterances already used as evidence

    # --- proposing -----------------------------------------------------------

    def propose_steps(
        self, summary: str, steps: list[Step], url: str, targets: dict[str, tuple[str, str]]
    ) -> Proposal:
        return self._add(
            Proposal(
                self._new_id(), "page_steps", summary, self.clock(), url, steps, targets=targets
            )
        )

    def propose_request(self, summary: str, request: ServiceRequestDraft) -> Proposal:
        return self._add(
            Proposal(self._new_id(), "service_request", summary, self.clock(), request=request)
        )

    def get(self, action_id: str) -> Proposal:
        try:
            return self.proposals[action_id]
        except KeyError:
            raise ConsentError(f"Unknown action_id {action_id!r}") from None

    def pending(self) -> list[Proposal]:
        return [p for p in self.proposals.values() if p.status == "pending"]

    # --- evidence --------------------------------------------------------------

    def note_agent_output(self) -> None:
        """The agent is speaking: pending proposals are now being read back to the customer."""
        now = self.clock()
        for proposal in self.pending():
            if proposal.readback_at is None:
                proposal.readback_at = now

    def note_readback_done(self) -> None:
        """The agent's turn ended (complete or interrupted): read-backs in progress are done."""
        now = self.clock()
        for proposal in self.pending():
            if proposal.readback_at is not None and proposal.readback_done_at is None:
                proposal.readback_done_at = now

    def voice_decision(
        self, action_id: str, utterances: Sequence[Utterance]
    ) -> tuple[Literal["yes", "no"], Utterance] | None:
        """Latest clear yes/no said in answer to the read-back, with the utterance as evidence."""
        proposal = self.get(action_id)
        for utterance in reversed(utterances):
            verdict = classify(utterance.text)
            if (
                verdict
                and utterance not in self._spent
                and proposal.counts_as_answer(utterance, verdict)
            ):
                return verdict, utterance
        return None

    # --- transitions -----------------------------------------------------------

    def approve(self, action_id: str, via: ConsentVia, evidence: Evidence) -> AuditEntry:
        return self._resolve(action_id, "approved", via, evidence)

    def decline(self, action_id: str, via: ConsentVia, evidence: Evidence) -> AuditEntry:
        return self._resolve(action_id, "declined", via, evidence)

    def cancel(self, action_id: str, via: ConsentVia, evidence: str | None) -> AuditEntry:
        return self._resolve(action_id, "cancelled", via, evidence)

    def expire_for_page(self, url: str, reloaded: bool = False) -> list[AuditEntry]:
        """Expire pending page actions proposed on a different page, or all after a reload."""
        stale = [
            p.action_id
            for p in self.pending()
            if p.kind == "page_steps" and (reloaded or page_key(p.url or "") != page_key(url))
        ]
        why = f"Page reloaded: {url}" if reloaded else f"Page changed to {url}"
        return [self._resolve(a, "expired", "system", why) for a in stale]

    def expire_stale(self) -> list[AuditEntry]:
        """Expire pending proposals older than PROPOSAL_TTL_SECONDS."""
        now = self.clock()
        stale = [p.action_id for p in self.pending() if now - p.created_at > PROPOSAL_TTL_SECONDS]
        return [self._resolve(a, "expired", "system", "No answer in time") for a in stale]

    def supersede_pending(self) -> list[AuditEntry]:
        """Cancel every pending proposal: a new one replaces them (only one is open at a time)."""
        return [
            self._resolve(p.action_id, "cancelled", "system", "Replaced by a newer proposal")
            for p in self.pending()
        ]

    # --- internals -------------------------------------------------------------

    def _add(self, proposal: Proposal) -> Proposal:
        self.proposals[proposal.action_id] = proposal
        return proposal

    def _new_id(self) -> str:
        return f"act-{uuid.uuid4().hex[:8]}"

    def _resolve(
        self, action_id: str, status: ConsentStatus, via: ConsentVia, evidence: Evidence
    ) -> AuditEntry:
        proposal = self.get(action_id)
        if proposal.status != "pending":
            raise ConsentError(f"Action {action_id} is already {proposal.status}")
        if isinstance(evidence, Utterance):
            if evidence in self._spent:
                raise ConsentError(f"{evidence.text!r} already decided another action")
            self._spent.add(evidence)
            evidence = evidence.text
        proposal.status = status
        entry = AuditEntry(action_id, status, via, evidence, self.clock())
        self.audit.append(entry)
        return entry
