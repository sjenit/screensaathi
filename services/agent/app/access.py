"""Optional shared access token, so a public deployment cannot be used by strangers.

With ACCESS_TOKEN unset (local dev) everything is open. With it set, the WebSocket needs
?token=<value> and the REST API needs `Authorization: Bearer <value>` (or ?token=).
"""

from __future__ import annotations

import hmac

from fastapi import HTTPException, Request

WS_UNAUTHORIZED = 4401


def token_ok(expected: str, provided: str | None) -> bool:
    if not expected:
        return True
    return provided is not None and hmac.compare_digest(expected.encode(), provided.encode())


def bearer(header: str | None) -> str | None:
    if header and header.lower().startswith("bearer "):
        return header[7:].strip()
    return None


async def require_token(request: Request) -> None:
    """FastAPI dependency for the REST API."""
    expected = request.app.state.services.settings.access_token
    provided = bearer(request.headers.get("authorization")) or request.query_params.get("token")
    if not token_ok(expected, provided):
        raise HTTPException(status_code=401, detail="Missing or wrong access token")
