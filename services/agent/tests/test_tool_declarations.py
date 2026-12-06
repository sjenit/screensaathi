"""The ADK must see clean tool schemas (no 'self', typed steps, enums)."""

from google.adk.tools import FunctionTool

from app.actions import ActionExecutor
from app.knowledge.retriever import Retriever
from app.product import ProductPack
from app.session import CallSession
from app.store import MemoryStore
from app.tools import AgentTools

from .fakes import FakeEmbedder, FakeSender, make_pack


def declarations(pack: ProductPack | None = None) -> dict:
    session = CallSession(FakeSender())
    pack = pack or make_pack()
    tools = AgentTools(
        session,
        ActionExecutor(session, pack.tickets, MemoryStore()),
        Retriever(FakeEmbedder(), []),
        pack,
    )
    result = {}
    for fn in tools.functions():
        declaration = FunctionTool(fn)._get_declaration()
        result[declaration.name] = declaration
    return result


def test_tool_names_and_parameters() -> None:
    decls = declarations()
    assert set(decls) == {
        "read_screen", "search_docs", "highlight", "propose_page_action",
        "propose_service_request", "confirm_action", "cancel_action", "handoff_to_human",
    }  # fmt: skip
    params = {name: d.parameters_json_schema or {} for name, d in decls.items()}
    assert set(params["highlight"]["properties"]) == {"element_id", "message"}
    assert "self" not in params["confirm_action"]["properties"]
    step = params["propose_page_action"]["$defs"]["StepSpec"]
    assert step["properties"]["op"]["enum"] == ["click", "type", "select", "check"]
    category = params["propose_service_request"]["properties"]["category"]
    assert category["enum"] == ["address_change", "data_correction", "other"]
    assert decls["read_screen"].description.startswith("Read the customer's current page")
