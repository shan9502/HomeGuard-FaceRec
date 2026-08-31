"""
channels/channel_manager.py — Multi-camera channel management.

A "channel" is an OpenCV-compatible camera source:
  - Local webcam (index: 0, 1, 2…)
  - Local video file (path: /path/to/video.mp4)
  - RTSP stream (rtsp://...)

Channels are started/stopped independently.
Each channel gets its own capture thread + rolling buffer.
"""

from __future__ import annotations

import logging
import threading
import time
from dataclasses import dataclass, field
from typing import Optional

import cv2
import numpy as np

logger = logging.getLogger(__name__)


@dataclass
class ChannelConfig:
    """Configuration for a single camera channel."""
    channel_id: str        # e.g., "CAM-01"
    name: str              # e.g., "Front Entrance"
    source: str            # "0" | "/path/to/video.mp4" | "rtsp://..."
    width: int = 1280
    height: int = 720
    enabled: bool = True

    def to_dict(self) -> dict:
        return {
            "channel_id": self.channel_id,
            "name": self.name,
            "source": self.source,
            "width": self.width,
            "height": self.height,
            "enabled": self.enabled,
        }


class CameraChannel:
    """A single running camera channel with background capture thread."""

    def __init__(self, config: ChannelConfig) -> None:
        self.config = config
        self._cap: Optional[cv2.VideoCapture] = None
        self._frame: Optional[np.ndarray] = None
        self._lock = threading.Lock()
        self._running = False
        self._thread: Optional[threading.Thread] = None
        self._fps: float = 0.0
        self._frame_count: int = 0
        self._last_error: Optional[str] = None

    def start(self) -> bool:
        """Open camera and start capture thread. Returns True on success."""
        source = self.config.source
        # Try integer index first
        try:
            src = int(source)
            self._cap = cv2.VideoCapture(src, cv2.CAP_DSHOW)
        except ValueError:
            self._cap = cv2.VideoCapture(source)

        if not self._cap.isOpened():
            # Fallback without backend hint
            try:
                src = int(source)
                self._cap = cv2.VideoCapture(src)
            except ValueError:
                pass

        if not self._cap.isOpened():
            self._last_error = f"Cannot open source: {source}"
            logger.error(f"Channel {self.config.channel_id}: {self._last_error}")
            return False

        self._cap.set(cv2.CAP_PROP_FRAME_WIDTH, self.config.width)
        self._cap.set(cv2.CAP_PROP_FRAME_HEIGHT, self.config.height)
        self._cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)

        self._running = True
        self._last_error = None
        self._thread = threading.Thread(target=self._loop, daemon=True)
        self._thread.start()
        logger.info(f"Channel {self.config.channel_id} ({self.config.name}) started")
        return True

    def _loop(self) -> None:
        t_last = time.perf_counter()
        while self._running:
            ret, frame = self._cap.read()
            if not ret:
                time.sleep(0.05)
                continue
            with self._lock:
                self._frame = frame
                self._frame_count += 1
            now = time.perf_counter()
            dt = now - t_last
            if dt > 0:
                self._fps = 0.9 * self._fps + 0.1 * (1.0 / dt)
            t_last = now

    def read(self) -> Optional[np.ndarray]:
        with self._lock:
            return self._frame.copy() if self._frame is not None else None

    def stop(self) -> None:
        self._running = False
        if self._thread:
            self._thread.join(timeout=2.0)
        if self._cap:
            self._cap.release()
        logger.info(f"Channel {self.config.channel_id} stopped")

    @property
    def fps(self) -> float:
        return round(self._fps, 1)

    @property
    def is_running(self) -> bool:
        return self._running

    @property
    def frame_count(self) -> int:
        return self._frame_count

    @property
    def last_error(self) -> Optional[str]:
        return self._last_error

    def status_dict(self) -> dict:
        return {
            **self.config.to_dict(),
            "running": self.is_running,
            "fps": self.fps,
            "frame_count": self.frame_count,
            "error": self.last_error,
        }


class ChannelManager:
    """Manages all active camera channels."""

    def __init__(self) -> None:
        self._channels: dict[str, CameraChannel] = {}
        self._configs: dict[str, ChannelConfig] = {}

    def add_channel(self, config: ChannelConfig, autostart: bool = True) -> CameraChannel:
        if config.channel_id in self._channels:
            self._channels[config.channel_id].stop()

        channel = CameraChannel(config)
        self._channels[config.channel_id] = channel
        self._configs[config.channel_id] = config

        if autostart and config.enabled:
            channel.start()

        return channel

    def get_channel(self, channel_id: str) -> Optional[CameraChannel]:
        return self._channels.get(channel_id)

    def list_channels(self) -> list[dict]:
        return [ch.status_dict() for ch in self._channels.values()]

    def stop_all(self) -> None:
        for ch in self._channels.values():
            ch.stop()

    def read(self, channel_id: str) -> Optional[np.ndarray]:
        ch = self._channels.get(channel_id)
        return ch.read() if ch else None

    def remove_channel(self, channel_id: str) -> bool:
        ch = self._channels.pop(channel_id, None)
        self._configs.pop(channel_id, None)
        if ch:
            ch.stop()
            return True
        return False

    @property
    def active_count(self) -> int:
        return sum(1 for ch in self._channels.values() if ch.is_running)


# Module-level singleton with default single webcam channel
channel_manager = ChannelManager()
DEFAULT_CHANNEL = ChannelConfig(
    channel_id="CAM-01",
    name="Primary Camera",
    source="0",
    width=1280,
    height=720,
)
