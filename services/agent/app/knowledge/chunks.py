"""Split markdown help articles into heading-sized chunks.

An article may name the on-screen control that does its task, and the left-menu page it is on:
  <!-- highlight: More; page: Reports -->
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from pathlib import Path

TARGET = re.compile(r"<!--\s*highlight:\s*([^;>]+?)\s*(?:;\s*page:\s*([^>]+?)\s*)?-->")


@dataclass(frozen=True)
class Target:
    label: str  # control label, e.g. "More"
    page: str | None  # left-menu link that opens its page, e.g. "Reports"


@dataclass(frozen=True)
class Chunk:
    id: str  # "<slug>/<section-number>"
    slug: str
    title: str  # article title
    section: str  # "## " heading, or "" for the intro
    body: str
    target: Target | None = None

    @property
    def url(self) -> str:
        return f"docs://{self.slug}"

    @property
    def text(self) -> str:
        """What gets embedded and shown to the model."""
        heading = f"{self.title} - {self.section}" if self.section else self.title
        return f"{heading}\n{self.body}"

    @property
    def content_hash(self) -> str:
        return hashlib.sha256(self.text.encode()).hexdigest()


def chunk_markdown(slug: str, markdown: str) -> list[Chunk]:
    title = slug
    target = None
    sections: list[tuple[str, list[str]]] = [("", [])]
    for line in markdown.splitlines():
        if match := TARGET.fullmatch(line.strip()):
            target = Target(match[1], match[2])
        elif line.startswith("# "):
            title = line[2:].strip()
        elif line.startswith("## "):
            sections.append((line[3:].strip(), []))
        else:
            sections[-1][1].append(line)
    chunks = []
    for section, lines in sections:
        body = "\n".join(lines).strip()
        if body:
            chunks.append(Chunk(f"{slug}/{len(chunks) + 1}", slug, title, section, body, target))
    return chunks


def load_chunks(docs_dir: Path) -> list[Chunk]:
    """Every *.md article in a product's docs folder, split into chunks."""
    chunks: list[Chunk] = []
    for path in sorted(docs_dir.glob("*.md")):
        chunks.extend(chunk_markdown(path.stem, path.read_text(encoding="utf-8")))
    return chunks
