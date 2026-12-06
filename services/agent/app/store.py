"""Persistence for call records, service requests, consent decisions and friction reports."""

from __future__ import annotations

from typing import Any, Protocol

from app.records import CallRecord

LIST_LIMIT = 50


class CallStore(Protocol):
    async def save_call(self, record: CallRecord) -> None: ...
    async def get_call(self, call_id: str) -> CallRecord | None: ...
    async def list_calls(self, limit: int | None = LIST_LIMIT) -> list[CallRecord]: ...  # None=all
    async def save_service_request(self, record: dict[str, Any]) -> None: ...
    async def save_consent(self, record: dict[str, Any]) -> None: ...
    async def save_friction(self, record: dict[str, Any]) -> None: ...
    async def list_friction(self, limit: int = LIST_LIMIT) -> list[dict[str, Any]]: ...


class MemoryStore:
    def __init__(self) -> None:
        self.calls: dict[str, CallRecord] = {}
        self.service_requests: list[dict[str, Any]] = []
        self.consents: list[dict[str, Any]] = []
        self.friction: list[dict[str, Any]] = []

    async def save_call(self, record: CallRecord) -> None:
        self.calls[record.call_id] = record.model_copy(deep=True)

    async def get_call(self, call_id: str) -> CallRecord | None:
        return self.calls.get(call_id)

    async def list_calls(self, limit: int | None = LIST_LIMIT) -> list[CallRecord]:
        return sorted(self.calls.values(), key=lambda c: c.started_at, reverse=True)[:limit]

    async def save_service_request(self, record: dict[str, Any]) -> None:
        self.service_requests.append(record)

    async def save_consent(self, record: dict[str, Any]) -> None:
        self.consents.append(record)

    async def save_friction(self, record: dict[str, Any]) -> None:
        self.friction.append(record)

    async def list_friction(self, limit: int = LIST_LIMIT) -> list[dict[str, Any]]:
        return sorted(self.friction, key=lambda f: f.get("at", 0), reverse=True)[:limit]


class FirestoreStore:
    """Collections: calls, service_requests, consents, friction_reports."""

    def __init__(self, project: str, database: str) -> None:
        from google.cloud import firestore  # imported lazily: only needed when STORE=firestore

        self._firestore = firestore
        self._db = firestore.AsyncClient(project=project, database=database)

    async def save_call(self, record: CallRecord) -> None:
        await self._db.collection("calls").document(record.call_id).set(record.model_dump())

    async def get_call(self, call_id: str) -> CallRecord | None:
        snapshot = await self._db.collection("calls").document(call_id).get()
        return CallRecord.model_validate(snapshot.to_dict()) if snapshot.exists else None

    async def list_calls(self, limit: int | None = LIST_LIMIT) -> list[CallRecord]:
        query = self._db.collection("calls").order_by(
            "started_at", direction=self._firestore.Query.DESCENDING
        )
        if limit is not None:
            query = query.limit(limit)
        return [CallRecord.model_validate(doc.to_dict()) async for doc in query.stream()]

    async def save_service_request(self, record: dict[str, Any]) -> None:
        await self._db.collection("service_requests").document(str(record["id"])).set(record)

    async def save_consent(self, record: dict[str, Any]) -> None:
        await self._db.collection("consents").add(record)

    async def save_friction(self, record: dict[str, Any]) -> None:
        await self._db.collection("friction_reports").document(record["call_id"]).set(record)

    async def list_friction(self, limit: int = LIST_LIMIT) -> list[dict[str, Any]]:
        query = (
            self._db.collection("friction_reports")
            .order_by("at", direction=self._firestore.Query.DESCENDING)
            .limit(limit)
        )
        return [doc.to_dict() async for doc in query.stream()]


def create_store(kind: str, project: str, database: str) -> CallStore:
    return FirestoreStore(project, database) if kind == "firestore" else MemoryStore()
