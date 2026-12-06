from pathlib import Path

from app.knowledge.chunks import chunk_markdown
from app.knowledge.retriever import Retriever

from .fakes import FakeEmbedder

DOC = """# Export invoices to CSV

## Steps
1. Click **Reports**.
2. Click **More**, then **Export CSV**.

## Notes
- One month at a time.
"""


def test_chunk_by_heading() -> None:
    chunks = chunk_markdown("export-invoices", DOC)
    assert [c.id for c in chunks] == ["export-invoices/1", "export-invoices/2"]
    assert chunks[0].title == "Export invoices to CSV"
    assert chunks[0].section == "Steps"
    assert chunks[0].url == "docs://export-invoices"
    assert chunks[0].text.startswith("Export invoices to CSV - Steps\n1. Click")


async def test_search_ranks_and_returns_sources(tmp_path: Path) -> None:
    chunks = chunk_markdown("export-invoices", DOC) + chunk_markdown(
        "update-gstin", "# Update GSTIN\n\n## Steps\nOpen Settings, type the GSTIN, save."
    )
    retriever = Retriever(FakeEmbedder(), chunks, tmp_path / "v.json")
    [hit] = await retriever.search("export csv", k=1)
    assert hit.chunk.slug == "export-invoices"
    source = hit.to_source()
    assert source.url == "docs://export-invoices"
    assert source.title == "Export invoices to CSV - Steps"
    hindi = await retriever.search("जीएसटी settings", k=1)  # fake synonyms stand in for Hindi
    assert hindi[0].chunk.slug == "update-gstin"


async def test_vectors_are_cached_by_content_hash(tmp_path: Path) -> None:
    chunks = chunk_markdown("export-invoices", DOC)
    cache = tmp_path / "cache" / "v.json"
    first = FakeEmbedder()
    await Retriever(first, chunks, cache).build()
    assert first.calls == [("document", 2)]
    second = FakeEmbedder()
    retriever = Retriever(second, chunks, cache)
    await retriever.build()
    await retriever.build()
    assert second.calls == []  # all from cache
    changed = chunk_markdown("export-invoices", DOC.replace("One month", "Each month"))
    third = FakeEmbedder()
    await Retriever(third, changed, cache).build()
    assert third.calls == [("document", 1)]  # only the edited chunk


async def test_empty_query_or_index(tmp_path: Path) -> None:
    assert await Retriever(FakeEmbedder(), [], tmp_path / "v.json").search("x") == []
    retriever = Retriever(FakeEmbedder(), chunk_markdown("a", DOC), tmp_path / "v.json")
    assert await retriever.search("   ") == []


async def test_corrupt_cache_is_ignored(tmp_path: Path) -> None:
    cache = tmp_path / "v.json"
    cache.write_text("{not json")
    embedder = FakeEmbedder()
    await Retriever(embedder, chunk_markdown("a", DOC), cache).build()
    assert embedder.calls == [("document", 2)]


def test_article_target_is_parsed_and_not_embedded() -> None:
    markdown = "# Export\n<!-- highlight: More; page: Reports -->\n\n## Steps\nClick More."
    [chunk] = chunk_markdown("export-invoices", markdown)
    assert chunk.target is not None
    assert (chunk.target.label, chunk.target.page) == ("More", "Reports")
    assert "highlight" not in chunk.text
    [plain] = chunk_markdown("x", "# X\n<!-- highlight: Status -->\nBody")
    assert plain.target is not None
    assert (plain.target.label, plain.target.page) == ("Status", None)
