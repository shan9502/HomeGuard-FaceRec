"""
routes_events.py — Event management endpoints.

GET  /events                     → list events (with pagination)
GET  /events/{event_id}          → get event detail + evidence
POST /events/{event_id}/review   → mark event as reviewed
POST /events/{event_id}/archive  → archive event
DELETE /events/{event_id}        → delete event
GET  /events/{event_id}/images/{index}  → serve evidence image
GET  /events/{event_id}/video    → serve evidence video clip
GET  /events/stats               → counts by status
"""

from __future__ import annotations

import logging
from pathlib import Path

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse

from app.events.event_engine import event_engine

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/events", tags=["events"])


@router.get("/stats")
async def get_stats():
    events = event_engine.list_events(include_archived=True, limit=10000)
    total = len(events)
    unreviewed = sum(1 for e in events if not e.reviewed and not e.archived)
    potential_matches = sum(1 for e in events if e.status == "POTENTIAL_MATCH")
    return {
        "total": total,
        "unreviewed": unreviewed,
        "potential_matches": potential_matches,
        "archived": sum(1 for e in events if e.archived),
    }


@router.get("")
async def list_events(
    include_archived: bool = Query(default=False),
    limit: int = Query(default=50, le=500),
    offset: int = Query(default=0),
):
    events = event_engine.list_events(
        include_archived=include_archived,
        limit=limit,
        offset=offset,
    )
    return {
        "count": len(events),
        "total": event_engine.count,
        "events": [e.to_dict() for e in events],
    }


@router.get("/{event_id}")
async def get_event(event_id: str):
    event = event_engine.get_event(event_id)
    if not event:
        raise HTTPException(404, f"Event '{event_id}' not found.")
    return event.to_dict()


@router.post("/{event_id}/review")
async def mark_reviewed(event_id: str):
    ok = event_engine.mark_reviewed(event_id)
    if not ok:
        raise HTTPException(404, f"Event '{event_id}' not found.")
    return {"message": f"Event {event_id} marked as reviewed."}


@router.post("/{event_id}/archive")
async def archive_event(event_id: str):
    ok = event_engine.archive_event(event_id)
    if not ok:
        raise HTTPException(404, f"Event '{event_id}' not found.")
    return {"message": f"Event {event_id} archived."}


@router.delete("/{event_id}")
async def delete_event(event_id: str):
    ok = event_engine.delete_event(event_id)
    if not ok:
        raise HTTPException(404, f"Event '{event_id}' not found.")
    return {"message": f"Event {event_id} deleted."}


@router.delete("")
async def clear_all_events():
    """Delete all events (bulk clear)."""
    with event_engine._lock:
        count = len(event_engine._events)
        event_engine._events.clear()
        event_engine._save()
    logger.info(f"Cleared all {count} events.")
    return {"message": f"Cleared {count} events.", "deleted": count}


@router.get("/{event_id}/images/{index}")
async def get_evidence_image(event_id: str, index: int):
    event = event_engine.get_event(event_id)
    if not event:
        raise HTTPException(404, "Event not found.")
    if index < 0 or index >= len(event.images):
        raise HTTPException(404, f"Image index {index} out of range.")
    path = Path(event.images[index].path)
    if not path.exists():
        raise HTTPException(404, "Evidence image file not found on disk.")
    return FileResponse(str(path), media_type="image/jpeg")


@router.get("/{event_id}/video")
async def get_evidence_video(event_id: str):
    event = event_engine.get_event(event_id)
    if not event:
        raise HTTPException(404, "Event not found.")
    if not event.video:
        raise HTTPException(404, "No video evidence for this event.")
    path = Path(event.video.path)
    if not path.exists():
        raise HTTPException(404, "Evidence video file not found on disk.")
    return FileResponse(str(path), media_type="video/mp4")
