"""Real Firestore round trip. Opt-in: RUN_FIRESTORE_TESTS=1 (needs ADC and GOOGLE_CLOUD_PROJECT)."""

import os
import uuid

import pytest

from app.records import CallRecord
from app.store import FirestoreStore

pytestmark = pytest.mark.skipif(
    os.environ.get("RUN_FIRESTORE_TESTS") != "1",
    reason="set RUN_FIRESTORE_TESTS=1",
)


async def test_call_record_round_trips() -> None:
    store = FirestoreStore(os.environ["GOOGLE_CLOUD_PROJECT"], "(default)")
    record = CallRecord(
        call_id=f"test-{uuid.uuid4().hex[:8]}",
        started_at=1.0,
        ended_at=2.0,
        languages=["Hindi", "Hinglish"],
        transcript=[{"role": "user", "text": "हाँ, कर दो", "at": 1.5}],
    )
    try:
        await store.save_call(record)
        loaded = await store.get_call(record.call_id)
        assert loaded is not None and loaded.model_dump() == record.model_dump()
    finally:
        await store._db.collection("calls").document(record.call_id).delete()
