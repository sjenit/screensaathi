"""Cosine top-k search over the help articles, with document vectors cached on disk."""

from __future__ import annotations

import asyncio
import json
import logging
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from app.knowledge.chunks import Chunk
from app.knowledge.embedder import Embedder
from app.protocol import Source

log = logging.getLogger(__name__)
DEFAULT_CACHE = Path(__file__).parent / ".cache" / "vectors.json"
SNIPPET_CHARS = 280


@dataclass(frozen=True)
class Hit:
    chunk: Chunk
    score: float

    def to_source(self) -> Source:
        body = " ".join(self.chunk.body.split())
        snippet = body if len(body) <= SNIPPET_CHARS else body[: SNIPPET_CHARS - 1] + "…"
        title = self.chunk.title + (f" - {self.chunk.section}" if self.chunk.section else "")
        return Source(id=self.chunk.id, title=title, snippet=snippet, url=self.chunk.url)


class VectorCache:
    """JSON file: {model: {content_hash: vector}}."""

    def __init__(self, path: Path) -> None:
        self.path = path

    def load(self, model: str) -> dict[str, list[float]]:
        if not self.path.exists():
            return {}
        try:
            return json.loads(self.path.read_text()).get(model, {})
        except (OSError, json.JSONDecodeError):
            log.warning("Ignoring unreadable vector cache %s", self.path)
            return {}

    def save(self, model: str, vectors: dict[str, list[float]]) -> None:
        data = {}
        if self.path.exists():
            try:
                data = json.loads(self.path.read_text())
            except (OSError, json.JSONDecodeError):
                data = {}
        data[model] = vectors
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(data))


class Retriever:
    def __init__(
        self, embedder: Embedder, chunks: list[Chunk], cache_path: Path | None = None
    ) -> None:
        self._embedder = embedder
        self._chunks = chunks
        self._cache = VectorCache(cache_path or DEFAULT_CACHE)
        self._matrix: np.ndarray | None = None
        self._lock = asyncio.Lock()

    async def build(self) -> None:
        """Embed every chunk (reusing cached vectors) and normalise the matrix. Idempotent."""
        async with self._lock:
            if self._matrix is not None:
                return
            model = self._embedder.model
            cached = self._cache.load(model)
            missing = [c for c in self._chunks if c.content_hash not in cached]
            if missing:
                vectors = await self._embedder.embed([c.text for c in missing], "document")
                cached.update({c.content_hash: v for c, v in zip(missing, vectors, strict=True)})
                current = {c.content_hash: cached[c.content_hash] for c in self._chunks}
                self._cache.save(model, current)
            matrix = np.array([cached[c.content_hash] for c in self._chunks], dtype=np.float32)
            self._matrix = _normalise(matrix)
            log.info(
                "Knowledge index: %d chunks, %d newly embedded", len(self._chunks), len(missing)
            )

    async def search(self, query: str, k: int = 3) -> list[Hit]:
        if not query.strip() or not self._chunks:
            return []
        await self.build()
        assert self._matrix is not None
        [vector] = await self._embedder.embed([query], "query")
        scores = self._matrix @ _normalise(np.array([vector], dtype=np.float32))[0]
        order = np.argsort(-scores)[:k]
        return [Hit(self._chunks[i], float(scores[i])) for i in order]


def _normalise(matrix: np.ndarray) -> np.ndarray:
    norms = np.linalg.norm(matrix, axis=1, keepdims=True)
    return matrix / np.where(norms == 0, 1, norms)
