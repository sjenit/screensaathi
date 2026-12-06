"""REST endpoints for the console page."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request

from app.access import require_token
from app.records import CallRecord
from app.services import Services
from app.stats import aggregate

router = APIRouter()
api = APIRouter(prefix="/api", dependencies=[Depends(require_token)])


def _services(request: Request) -> Services:
    return request.app.state.services


@router.get("/health")
async def health() -> dict[str, bool]:
    return {"ok": True}


@api.get("/calls")
async def list_calls(request: Request) -> list[CallRecord]:
    return await _services(request).store.list_calls()


@api.get("/calls/{call_id}")
async def get_call(call_id: str, request: Request) -> CallRecord:
    record = await _services(request).store.get_call(call_id)
    if record is None:
        raise HTTPException(status_code=404, detail="Call not found")
    return record


@api.get("/stats")
async def stats(request: Request) -> dict[str, Any]:
    return aggregate(await _services(request).store.list_calls(limit=None))  # every call


@api.get("/friction")
async def friction(request: Request) -> list[dict[str, Any]]:
    return await _services(request).store.list_friction()


router.include_router(api)
