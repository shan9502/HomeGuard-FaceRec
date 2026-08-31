"""
events/evidence.py — Evidence capture: 4 still images + rolling video buffer clip.

Rolling buffer design:
  Each camera channel maintains a deque of recent raw frames.
  When a match event fires, we:
    1. Capture 4 still frames at configurable intervals.
    2. Flush the pre-event frames from the rolling buffer.
    3. Continue capturing post-event frames.
    4. Write everything to an MP4 evidence clip.

This ensures the clip contains context BEFORE the detection — not just after.

Storage layout:
  evidence/YYYY/MM/DD/EVT-XXXXXX/
    event.json
    frame_01.jpg … frame_04.jpg
    clip.mp4
"""

from __future__ import annotations

import hashlib
import json
import logging
import time
from collections import deque
from datetime import datetime, timezone
from pathlib import Path
from threading import Lock
from typing import Optional

import cv2
import numpy as np

from app.config import EVIDENCE_DIR, settings
from app.events.models import EvidenceFile, MatchEvent

logger = logging.getLogger(__name__)


# ── Helpers ────────────────────────────────────────────────────────────────

def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(8192), b""):
            h.update(chunk)
    return h.hexdigest()


def _event_dir(event_id: str, ts: datetime) -> Path:
    day_dir = EVIDENCE_DIR / str(ts.year) / f"{ts.month:02d}" / f"{ts.day:02d}"
    day_dir.mkdir(parents=True, exist_ok=True)
    return day_dir / event_id


# ── Rolling Frame Buffer ───────────────────────────────────────────────────

class RollingFrameBuffer:
    """
    Thread-safe deque of recent (frame, timestamp) tuples for one channel.

    Keeps the last `max_seconds` of footage at the given fps estimate.
    Pre-event frames come from this buffer; post-event frames are added live.
    """

    def __init__(self, max_seconds: float = 10.0, fps_estimate: float = 15.0) -> None:
        self._max_len = int(max_seconds * fps_estimate) + 10
        self._buf: deque[tuple[np.ndarray, float]] = deque(maxlen=self._max_len)
        self._lock = Lock()

    def push(self, frame: np.ndarray) -> None:
        with self._lock:
            self._buf.append((frame.copy(), time.time()))

    def snapshot(self) -> list[tuple[np.ndarray, float]]:
        """Return a copy of current buffer contents (oldest first)."""
        with self._lock:
            return list(self._buf)

    def clear(self) -> None:
        with self._lock:
            self._buf.clear()


# ── Evidence Capture ───────────────────────────────────────────────────────

class EvidenceCapturer:
    """
    Captures evidence (4 images + rolling-buffer video clip) for a match event.

    Call capture() from the event engine once a stable match is confirmed.
    Runs synchronously — call from a thread executor to avoid blocking.
    """

    def capture(
        self,
        event: MatchEvent,
        rolling_buffer: RollingFrameBuffer,
        live_camera_fn,        # callable() → Optional[np.ndarray]
        video_fps: float = 15.0,
    ) -> MatchEvent:
        """
        Perform evidence capture and update the event with file references.

        Args:
            event: The match event to attach evidence to.
            rolling_buffer: Pre-event frame buffer for the channel.
            live_camera_fn: Function to call for fresh live frames (post-event).
            video_fps: Estimated FPS for video codec.

        Returns:
            Updated event with images and video attached.
        """
        ts = datetime.fromisoformat(event.timestamp)
        ev_dir = _event_dir(event.event_id, ts)
        ev_dir.mkdir(parents=True, exist_ok=True)
        event.evidence_dir = str(ev_dir)

        # ── 4 still images ────────────────────────────────────────────────
        images = self._capture_stills(ev_dir, live_camera_fn)
        event.images = images

        # ── Rolling-buffer video clip ─────────────────────────────────────
        video = self._create_clip(ev_dir, rolling_buffer, live_camera_fn, video_fps)
        event.video = video

        # ── Write event.json ──────────────────────────────────────────────
        json_path = ev_dir / "event.json"
        with open(json_path, "w", encoding="utf-8") as f:
            json.dump(event.to_dict(), f, indent=2, ensure_ascii=False)

        logger.info(
            f"Evidence saved: {event.event_id} → {ev_dir} "
            f"({len(images)} images, video={video is not None})"
        )
        return event

    def _capture_stills(
        self,
        ev_dir: Path,
        live_camera_fn,
    ) -> list[EvidenceFile]:
        """Capture settings.evidence_image_count still frames."""
        images: list[EvidenceFile] = []
        interval_s = settings.evidence_image_interval_ms / 1000.0

        for i in range(settings.evidence_image_count):
            frame = live_camera_fn()
            if frame is None:
                logger.warning(f"Still capture {i+1}: no frame available")
                time.sleep(interval_s)
                continue

            filename = f"frame_{i+1:02d}.jpg"
            path = ev_dir / filename
            cv2.imwrite(str(path), frame, [cv2.IMWRITE_JPEG_QUALITY, 92])

            sha = _sha256_file(path)
            images.append(EvidenceFile(
                filename=filename,
                path=str(path),
                sha256=sha,
                file_type="image",
                size_bytes=path.stat().st_size,
            ))
            logger.debug(f"Still {i+1}: {filename} ({path.stat().st_size} bytes)")

            if i < settings.evidence_image_count - 1:
                time.sleep(interval_s)

        return images

    def _create_clip(
        self,
        ev_dir: Path,
        rolling_buffer: RollingFrameBuffer,
        live_camera_fn,
        video_fps: float,
    ) -> Optional[EvidenceFile]:
        """
        Create evidence clip from pre-event buffer + live post-event frames.
        """
        clip_path = ev_dir / "clip.mp4"

        # Grab pre-event frames
        pre_frames = rolling_buffer.snapshot()
        # Keep only the last N seconds
        cutoff = time.time() - settings.video_buffer_pre_seconds
        pre_frames = [(f, t) for f, t in pre_frames if t >= cutoff]
        pre_only = [f for f, _ in pre_frames]

        # Capture post-event frames
        post_frames: list[np.ndarray] = []
        post_end = time.time() + settings.video_buffer_post_seconds
        while time.time() < post_end:
            frame = live_camera_fn()
            if frame is not None:
                post_frames.append(frame)
            time.sleep(1.0 / video_fps)

        all_frames = pre_only + post_frames
        if not all_frames:
            logger.warning("No frames for evidence clip")
            return None

        # Determine dimensions from first frame
        h, w = all_frames[0].shape[:2]

        try:
            import imageio
            # Use 'ffmpeg' plugin and strictly 'libx264' for maximal portability & efficiency.
            # pixelformat='yuv420p' ensures basic video players (like QuickTime/Windows Media Player) support it.
            with imageio.get_writer(
                str(clip_path),
                format='FFMPEG',
                mode='I',
                fps=video_fps,
                codec='libx264',
                pixelformat='yuv420p',
                quality=7,  # 0-10 scale; 7 provides excellent quality with very small file size
                macro_block_size=16, # required for h264
            ) as writer:
                for frame in all_frames:
                    if frame.shape[:2] != (h, w):
                        frame = cv2.resize(frame, (w, h))
                    
                    # Convert BGR (OpenCV) to RGB (imageio)
                    rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                    writer.append_data(rgb_frame)
        except Exception as exc:
            logger.error(f"Video write error: {exc}")
            return None

        if not clip_path.exists() or clip_path.stat().st_size == 0:
            return None

        sha = _sha256_file(clip_path)
        return EvidenceFile(
            filename="clip.mp4",
            path=str(clip_path),
            sha256=sha,
            file_type="video",
            size_bytes=clip_path.stat().st_size,
        )


# Module-level capturer
capturer = EvidenceCapturer()
