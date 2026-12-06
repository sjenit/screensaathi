"""Text embedders. The retriever depends only on the Embedder protocol, so tests use a fake."""

from __future__ import annotations

from typing import Literal, Protocol

from google import genai
from google.genai import types

EmbedKind = Literal["query", "document"]
_TASK_TYPES: dict[EmbedKind, str] = {"query": "RETRIEVAL_QUERY", "document": "RETRIEVAL_DOCUMENT"}
BATCH_SIZE = 16


class Embedder(Protocol):
    model: str

    async def embed(self, texts: list[str], kind: EmbedKind) -> list[list[float]]: ...


class GeminiEmbedder:
    """Vertex AI embeddings (multilingual, so a Hindi query finds an English article)."""

    def __init__(self, project: str, location: str, model: str) -> None:
        self.model = model
        self._client = genai.Client(vertexai=True, project=project, location=location)

    async def embed(self, texts: list[str], kind: EmbedKind) -> list[list[float]]:
        vectors: list[list[float]] = []
        config = types.EmbedContentConfig(task_type=_TASK_TYPES[kind])
        for start in range(0, len(texts), BATCH_SIZE):
            batch = texts[start : start + BATCH_SIZE]
            response = await self._client.aio.models.embed_content(
                model=self.model, contents=batch, config=config
            )
            vectors.extend(list(e.values or []) for e in response.embeddings or [])
        if len(vectors) != len(texts):
            raise RuntimeError(f"Expected {len(texts)} embeddings, got {len(vectors)}")
        return vectors
