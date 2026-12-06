import pytest

from app.consent import PROPOSAL_TTL_SECONDS, ConsentError, ConsentManager, Utterance
from app.protocol import ClickStep, ServiceRequestDraft, TypeStep

from .fakes import FakeClock

URL = "http://localhost:8090/desk/selling/customer/Sharma%20Electricals"
STEPS = [TypeStep(element_id="ss-9", text="24AAACS1234F1ZY"), ClickStep(element_id="ss-13")]
TARGETS = {"ss-9": ("textbox", "Tax ID"), "ss-13": ("button", "Save")}
REQUEST = ServiceRequestDraft(category="other", subject="x", details={})


@pytest.fixture
def manager() -> ConsentManager:
    return ConsentManager(clock=FakeClock())


def propose(manager: ConsentManager, summary: str = "s"):
    return manager.propose_steps(summary, STEPS, URL, TARGETS)


def said(manager: ConsentManager, text: str, started_at: float | None = None) -> Utterance:
    """A final transcript arriving now; started_at = time of its first partial, if any."""
    return Utterance(text, manager.clock(), started_at)


def test_voice_decision_needs_a_readback(manager: ConsentManager) -> None:
    proposal = propose(manager, "Fill GSTIN and save")
    # The request itself ("... update kar do") can arrive after the proposal: it must not count.
    request = said(manager, "मेरा GST नंबर अपडेट कर दो")
    assert manager.voice_decision(proposal.action_id, [request]) is None
    manager.note_agent_output()
    manager.note_readback_done()
    assert manager.voice_decision(proposal.action_id, [request]) is None
    answer = said(manager, "हाँ कर दो")
    assert manager.voice_decision(proposal.action_id, [request, answer]) == ("yes", answer)


def test_request_whose_final_lands_after_readback_audio_is_not_consent(
    manager: ConsentManager,
) -> None:
    started = manager.clock()  # the customer starts speaking the request
    proposal = propose(manager)
    manager.note_agent_output()  # first read-back audio
    # The request's final transcript only lands now, mid read-back.
    late_request = said(manager, "GSTIN update kar do", started_at=started)
    unknown_start = said(manager, "GSTIN update kar do")
    assert manager.voice_decision(proposal.action_id, [late_request]) is None
    assert manager.voice_decision(proposal.action_id, [unknown_start]) is None
    manager.note_readback_done()  # still before the read-back turn ended: never counts
    assert manager.voice_decision(proposal.action_id, [late_request, unknown_start]) is None


def test_utterance_started_during_readback_counts(manager: ConsentManager) -> None:
    proposal = propose(manager)
    manager.note_agent_output()
    answer = said(manager, "haan ji", started_at=manager.clock())  # spoken over the read-back
    assert manager.voice_decision(proposal.action_id, [answer]) == ("yes", answer)


def test_a_no_counts_as_soon_as_the_readback_starts(manager: ConsentManager) -> None:
    proposal = propose(manager)
    manager.note_agent_output()
    no = said(manager, "nahi ruko")  # no partial, read-back turn not over yet
    yes = said(manager, "haan")
    assert manager.voice_decision(proposal.action_id, [no]) == ("no", no)
    assert manager.voice_decision(proposal.action_id, [yes]) is None


def test_latest_clear_answer_wins(manager: ConsentManager) -> None:
    proposal = propose(manager)
    manager.note_agent_output()
    manager.note_readback_done()
    utterances = [said(manager, "haan"), said(manager, "nahi ruko"), said(manager, "hmm")]
    assert manager.voice_decision(proposal.action_id, utterances) == ("no", utterances[1])


def test_readback_times_are_set_once(manager: ConsentManager) -> None:
    proposal = propose(manager)
    manager.note_readback_done()  # zero-audio turn end right after the tool call: ignored
    assert proposal.readback_done_at is None
    manager.note_agent_output()
    first = proposal.readback_at
    manager.note_agent_output()
    assert proposal.readback_at == first
    manager.note_readback_done()
    done = proposal.readback_done_at
    manager.note_readback_done()
    assert proposal.readback_done_at == done


def test_one_utterance_decides_one_action(manager: ConsentManager) -> None:
    first = propose(manager)
    manager.note_agent_output()
    manager.note_readback_done()
    yes = said(manager, "haan ji")
    manager.approve(first.action_id, "voice", yes)
    assert manager.audit[-1].evidence == "haan ji"
    second = propose(manager)
    second.readback_at = second.readback_done_at = yes.at - 1  # pretend it was read back too
    assert manager.voice_decision(second.action_id, [yes]) is None
    with pytest.raises(ConsentError, match="already decided"):
        manager.approve(second.action_id, "voice", yes)
    assert second.status == "pending"


def test_transitions_are_logged_and_final(manager: ConsentManager) -> None:
    proposal = propose(manager)
    entry = manager.approve(proposal.action_id, "button", "Pressed Do it for me")
    assert proposal.status == "approved"
    assert manager.audit == [entry]
    assert entry.to_record()["via"] == "button"
    with pytest.raises(ConsentError):
        manager.cancel(proposal.action_id, "voice", "no")
    with pytest.raises(ConsentError):
        manager.get("act-missing")


def test_url_change_expires_only_pending_page_actions(manager: ConsentManager) -> None:
    page_action = propose(manager)
    approved = propose(manager, "t")
    manager.approve(approved.action_id, "voice", "haan")
    request = manager.propose_request("Change state", REQUEST)
    assert manager.expire_for_page(URL + "#top") == []  # same page
    expired = manager.expire_for_page(
        "http://localhost:8090/desk/accounts/sales-invoice/ACC-SINV-2026-00003"
    )
    assert [e.action_id for e in expired] == [page_action.action_id]
    assert expired[0].status == "expired"
    assert expired[0].via == "system"
    assert approved.status == "approved"
    assert request.status == "pending"


def test_reload_expires_page_actions_on_the_same_url(manager: ConsentManager) -> None:
    page_action = propose(manager)
    [entry] = manager.expire_for_page(URL, reloaded=True)
    assert (entry.action_id, entry.status, entry.evidence) == (
        page_action.action_id,
        "expired",
        f"Page reloaded: {URL}",
    )


def test_new_proposal_supersedes_every_pending_one(manager: ConsentManager) -> None:
    steps = propose(manager)
    request = manager.propose_request("File it", REQUEST)
    entries = manager.supersede_pending()
    assert [e.action_id for e in entries] == [steps.action_id, request.action_id]
    assert {steps.status, request.status} == {"cancelled"}
    assert manager.pending() == []


def test_proposals_expire_after_ttl(manager: ConsentManager) -> None:
    proposal = propose(manager)
    assert manager.expire_stale() == []
    manager.clock.now += PROPOSAL_TTL_SECONDS
    [entry] = manager.expire_stale()
    assert (entry.action_id, entry.status, entry.via) == (proposal.action_id, "expired", "system")
