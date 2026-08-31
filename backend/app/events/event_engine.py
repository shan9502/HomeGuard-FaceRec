"""
events/event_engine.py — Match event creation, deduplication, and persistence.

Flow:
  Stable match confirmed (via stabilizer)
    ↓
  Check cooldown (suppress same subject+channel repeat within N seconds)
    ↓
  Create MatchEvent
    ↓
  Trigger evidence capture (async, in thread executor)
    ↓
  Persist event to events.json
    ↓
  Broadcast to WebSocket clients
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Optional

from app.config import DATA_DIR, EVIDENCE_DIR, settings
from app.events.models import MatchEvent
from app.events.evidence import RollingFrameBuffer, capturer

logger = logging.getLogger(__name__)

EVENTS_JSON_PATH = DATA_DIR / "events.json"
_EVENT_COUNTER_PATH = DATA_DIR / "event_counter.txt"


def _next_event_id() -> str:
    """Generate sequential EVT-XXXXXX IDs."""
    counter = 0
    if _EVENT_COUNTER_PATH.exists():
        try:
            counter = int(_EVENT_COUNTER_PATH.read_text().strip())
        except ValueError:
            counter = 0
    counter += 1
    _EVENT_COUNTER_PATH.write_text(str(counter))
    return f"EVT-{counter:06d}"


class EventEngine:
    """
    Manages watchlist match events, deduplication, evidence capture, and persistence.
    """

    def __init__(self) -> None:
        self._events: list[MatchEvent] = []
        self._lock = threading.Lock()
        # Cooldown tracker: (subject_id, channel_id) → last_event_time
        self._cooldowns: dict[tuple[str, str], float] = {}
        # WebSocket broadcast callback (set externally)
        self._broadcast_fn: Optional[Callable] = None
        # Rolling buffers per channel_id
        self._buffers: dict[str, RollingFrameBuffer] = {}

    # ── Lifecycle ──────────────────────────────────────────────────────────

    def load(self) -> None:
        """Load persisted events from events.json."""
        if EVENTS_JSON_PATH.exists():
            try:
                with open(EVENTS_JSON_PATH, "r", encoding="utf-8-sig") as f:
                    data = json.load(f)
                for d in data:
                    ev = MatchEvent(
                        event_id=d["event_id"],
                        timestamp=d["timestamp"],
                        channel_id=d["channel_id"],
                        channel_name=d.get("channel_name", d["channel_id"]),
                        subject_id=d["subject_id"],
                        subject_name=d["subject_name"],
                        similarity=d["similarity"],
                        model_name=d.get("model_name", "buffalo_l"),
                        status=d.get("status", "POTENTIAL_MATCH"),
                        reviewed=d.get("reviewed", False),
                        archived=d.get("archived", False),
                        evidence_dir=d.get("evidence_dir", ""),
                    )
                    self._events.append(ev)
                logger.info(f"Loaded {len(self._events)} events from {EVENTS_JSON_PATH}")
            except Exception as exc:
                logger.error(f"Failed to load events: {exc}")
        else:
            logger.info("No events.json found — starting fresh.")

    def _save(self) -> None:
        with open(EVENTS_JSON_PATH, "w", encoding="utf-8") as f:
            json.dump([e.to_dict() for e in self._events], f, indent=2)

    # ── Rolling Buffers ────────────────────────────────────────────────────

    def get_buffer(self, channel_id: str) -> RollingFrameBuffer:
        if channel_id not in self._buffers:
            self._buffers[channel_id] = RollingFrameBuffer(
                max_seconds=settings.video_buffer_pre_seconds + 2,
                fps_estimate=15.0,
            )
        return self._buffers[channel_id]

    def push_frame(self, channel_id: str, frame) -> None:
        self.get_buffer(channel_id).push(frame)

    # ── Event Creation ─────────────────────────────────────────────────────

    def on_stable_match(
        self,
        subject_id: str,
        subject_name: str,
        similarity: float,
        channel_id: str,
        channel_name: str,
        model_name: str,
        live_camera_fn: Callable,
    ) -> Optional[MatchEvent]:
        """
        Called when the stabilizer confirms a watchlist match.
        Returns a new MatchEvent if one was created (not suppressed by cooldown).
        """
        now = time.time()
        with self._lock:
            # This policy is deliberately subject-wide (not per camera): two
            # nearby cameras observing the same person still create one clear
            # evidence trail rather than a burst of duplicates.
            recent_subject_events = [
                event for event in self._events
                if event.subject_id == subject_id
                and now - _event_timestamp(event.timestamp) < settings.event_subject_window_seconds
            ]
            if len(recent_subject_events) >= settings.max_events_per_subject_window:
                logger.info("Event suppressed for %s: two-event window limit reached", subject_name)
                return None

            if recent_subject_events:
                latest_time = max(_event_timestamp(event.timestamp) for event in recent_subject_events)
                if now - latest_time < settings.event_min_gap_seconds:
                    logger.info("Event suppressed for %s: one-hour minimum gap", subject_name)
                    return None

            key = (subject_id, channel_id)
            self._cooldowns[key] = now
            event_id = _next_event_id()
            timestamp = datetime.now(timezone.utc).isoformat()
            event = MatchEvent(
                event_id=event_id,
                timestamp=timestamp,
                channel_id=channel_id,
                channel_name=channel_name,
                subject_id=subject_id,
                subject_name=subject_name,
                similarity=similarity,
                model_name=model_name,
                status="POTENTIAL_MATCH",
            )
            self._events.insert(0, event)  # newest first
            self._save()

        logger.info(
            f"EVENT CREATED: {event_id} | {subject_name} | "
            f"channel={channel_id} | similarity={similarity:.3f}"
        )

        # Trigger evidence capture in background thread
        buffer = self.get_buffer(channel_id)
        thread = threading.Thread(
            target=self._capture_evidence_thread,
            args=(event, buffer, live_camera_fn),
            daemon=True,
        )
        thread.start()

        # Broadcast to WebSocket clients
        if self._broadcast_fn:
            try:
                asyncio.get_event_loop().call_soon_threadsafe(
                    asyncio.ensure_future,
                    self._broadcast_fn(event.to_dict()),
                )
            except Exception as exc:
                logger.warning(f"Event broadcast error: {exc}")

        return event

    def _capture_evidence_thread(
        self,
        event: MatchEvent,
        buffer: RollingFrameBuffer,
        live_camera_fn: Callable,
    ) -> None:
        """Evidence capture runs in a background thread (non-blocking for recognition)."""
        try:
            updated = capturer.capture(event, buffer, live_camera_fn)
            with self._lock:
                # Update the event in our list with evidence
                for i, e in enumerate(self._events):
                    if e.event_id == updated.event_id:
                        self._events[i] = updated
                        break
                self._save()
        except Exception as exc:
            logger.error(f"Evidence capture failed for {event.event_id}: {exc}")

    # ── CRUD ───────────────────────────────────────────────────────────────

    def list_events(
        self,
        include_archived: bool = False,
        limit: int = 100,
        offset: int = 0,
    ) -> list[MatchEvent]:
        with self._lock:
            events = [e for e in self._events if include_archived or not e.archived]
        return events[offset: offset + limit]

    def get_event(self, event_id: str) -> Optional[MatchEvent]:
        with self._lock:
            for e in self._events:
                if e.event_id == event_id:
                    return e
        return None

    def mark_reviewed(self, event_id: str) -> bool:
        with self._lock:
            for e in self._events:
                if e.event_id == event_id:
                    e.reviewed = True
                    self._save()
                    return True
        return False

    def archive_event(self, event_id: str) -> bool:
        with self._lock:
            for e in self._events:
                if e.event_id == event_id:
                    e.archived = True
                    self._save()
                    return True
        return False

    def delete_event(self, event_id: str) -> bool:
        with self._lock:
            before = len(self._events)
            self._events = [e for e in self._events if e.event_id != event_id]
            if len(self._events) < before:
                self._save()
                return True
        return False

    def set_broadcast_fn(self, fn: Callable) -> None:
        self._broadcast_fn = fn

    def clear_cooldown(self, subject_id: str) -> None:
        """Remove cooldown for a specific subject (e.g. after re-enrollment)."""
        keys_to_remove = [k for k in self._cooldowns if k[0] == subject_id]
        for k in keys_to_remove:
            del self._cooldowns[k]

    def clear_all_cooldowns(self) -> None:
        """Clear all event cooldowns — use when watchlist changes significantly."""
        self._cooldowns.clear()

    @property
    def count(self) -> int:
        return len(self._events)


def _event_timestamp(value: str) -> float:
    """Read legacy or ISO event timestamps without making event creation fail."""
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()
    except (TypeError, ValueError):
        return 0.0


# Module-level singleton
event_engine = EventEngine()
