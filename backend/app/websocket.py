"""
websocket.py — WebSocket recognition endpoint (plan2 update).

Now integrates:
  - Watchlist identification (not simple registry)
  - Event engine notification on stable matches
  - Rolling frame buffer push for evidence pre-capture
  - channel_id passed from client
"""

from __future__ import annotations

import asyncio
import logging
import time
from typing import Optional

import cv2
import numpy as np
from fastapi import WebSocket, WebSocketDisconnect

from app.config import settings
from app.recognition.engine import engine
from app.recognition.models import FaceResult, RecognitionStatus, RecognitionFrame
from app.recognition.stabilizer import stabilizer
from app.watchlist.watchlist import watchlist
from app.events.event_engine import event_engine
from app.channels.channel_manager import channel_manager

logger = logging.getLogger(__name__)


async def recognize_websocket(websocket: WebSocket) -> None:
    """
    WebSocket handler for /ws/recognize.

    Protocol:
      Client → JSON handshake: { "channel_id": "CAM-01" }
               then sends raw JPEG frames as binary messages.
      Server → JSON RecognitionFrame results.
    """
    await websocket.accept()
    logger.info(f"WebSocket connected: {websocket.client}")

    frame_index = 0
    fps_tracker = FPSTracker()
    channel_id = "CAM-01"
    channel_name = "Primary Camera"

    # First message can optionally be a JSON handshake
    try:
        first = await asyncio.wait_for(websocket.receive(), timeout=2.0)
        if first.get("type") == "websocket.receive":
            if first.get("text"):
                import json as _json
                cfg = _json.loads(first["text"])
                channel_id = cfg.get("channel_id", channel_id)
                channel_name = cfg.get("channel_name", channel_name)
            elif first.get("bytes"):
                # Already a frame — process it as first frame
                await _process_frame_bytes(
                    first["bytes"], websocket, fps_tracker,
                    frame_index, channel_id, channel_name
                )
                frame_index += 1
    except (asyncio.TimeoutError, Exception):
        pass  # no handshake — that's fine

    # Get rolling buffer for this channel
    buffer = event_engine.get_buffer(channel_id)

    try:
        while True:
            data = await websocket.receive_bytes()
            frame_index += 1
            fps = fps_tracker.tick()

            result = await asyncio.get_event_loop().run_in_executor(
                None,
                _run_recognition,
                data,
                frame_index,
                channel_id,
                channel_name,
                fps,
                buffer,
            )

            result.fps = fps
            result.frame_index = frame_index
            result.model_name = engine.model_name
            result.channel_id = channel_id

            await websocket.send_json(result.to_dict())

    except WebSocketDisconnect:
        logger.info(f"WebSocket disconnected: {websocket.client}")
    except Exception as exc:
        logger.error(f"WebSocket error: {exc}", exc_info=True)
        try:
            await websocket.close()
        except Exception:
            pass


async def _process_frame_bytes(data, websocket, fps_tracker, frame_index, channel_id, channel_name):
    fps = fps_tracker.tick()
    buffer = event_engine.get_buffer(channel_id)
    result = await asyncio.get_event_loop().run_in_executor(
        None, _run_recognition, data, frame_index, channel_id, channel_name, fps, buffer
    )
    result.fps = fps
    await websocket.send_json(result.to_dict())


def _decode_jpeg(data: bytes) -> Optional[np.ndarray]:
    try:
        arr = np.frombuffer(data, dtype=np.uint8)
        return cv2.imdecode(arr, cv2.IMREAD_COLOR)
    except Exception:
        return None


def _run_recognition(
    data: bytes,
    frame_index: int,
    channel_id: str,
    channel_name: str,
    fps: float,
    buffer,
) -> RecognitionFrame:
    """Synchronous recognition pipeline (runs in thread executor)."""
    import time as _time

    frame = _decode_jpeg(data)
    if frame is None:
        return RecognitionFrame(channel_id=channel_id)

    # Push to rolling buffer for pre-event evidence
    buffer.push(frame)

    # Detection + embedding
    face_results, inference_ms = engine.process_frame(frame)
    detection_ms = inference_ms

    if not face_results:
        return RecognitionFrame(
            faces=[],
            detection_ms=detection_ms,
            channel_id=channel_id,
        )

    # Watchlist identification via FAISS
    t_faiss_total = 0.0
    recognition_ms_total = 0.0

    for face in face_results:
        if face.embedding is None:
            continue

        face.status = RecognitionStatus.ANALYZING
        t_rec = _time.perf_counter()

        subject_id, name, similarity, faiss_ms = watchlist.identify(face.embedding)
        recognition_ms_total += (_time.perf_counter() - t_rec) * 1000
        t_faiss_total += faiss_ms

        if name is not None:
            face.identity = name
            face.identity_id = subject_id
            face.similarity = similarity
            face.status = RecognitionStatus.POTENTIAL_MATCH
        else:
            face.identity = None
            face.identity_id = None
            face.similarity = similarity
            face.status = RecognitionStatus.UNKNOWN

    # Temporal stabilization
    stabilized = stabilizer.update(face_results)

    # Fire event engine for stable potential matches
    for face in stabilized:
        if (
            face.status == RecognitionStatus.POTENTIAL_MATCH
            and face.identity_id
            and face.identity
        ):
            ch = channel_manager.get_channel(channel_id)
            
            def get_live_frame():
                if ch and ch.is_running:
                    f = ch.read()
                    if f is not None:
                        return f
                snapshots = buffer.snapshot()
                if snapshots:
                    return snapshots[-1][0]
                return None

            event_engine.on_stable_match(
                subject_id=face.identity_id,
                subject_name=face.identity,
                similarity=face.similarity,
                channel_id=channel_id,
                channel_name=channel_name,
                model_name=engine.model_name,
                live_camera_fn=get_live_frame,
            )

    return RecognitionFrame(
        faces=stabilized,
        detection_ms=round(detection_ms, 1),
        recognition_ms=round(recognition_ms_total, 1),
        faiss_ms=round(t_faiss_total, 2),
        channel_id=channel_id,
    )


class FPSTracker:
    def __init__(self) -> None:
        self._fps: float = 0.0
        self._last: float = time.perf_counter()

    def tick(self) -> float:
        now = time.perf_counter()
        elapsed = now - self._last
        self._last = now
        if elapsed > 0:
            self._fps = 0.9 * self._fps + 0.1 * (1.0 / elapsed)
        return round(self._fps, 1)
