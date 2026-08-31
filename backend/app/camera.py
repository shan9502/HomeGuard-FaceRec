"""
camera.py — Thread-safe OpenCV webcam wrapper.

Runs a background capture thread so that frame reads are always current.
The main thread consumes the latest frame without waiting for I/O.
"""

from __future__ import annotations

import logging
import threading
import time
from typing import Optional

import cv2
import numpy as np

logger = logging.getLogger(__name__)


class Camera:
    """
    OpenCV webcam with background capture thread.

    Usage:
        camera = Camera(index=0)
        camera.start()
        frame = camera.read()   # always latest frame
        camera.stop()
    """

    def __init__(self, index: int = 0, width: int = 1280, height: int = 720) -> None:
        self.index = index
        self.width = width
        self.height = height

        self._cap: Optional[cv2.VideoCapture] = None
        self._frame: Optional[np.ndarray] = None
        self._lock = threading.Lock()
        self._running = False
        self._thread: Optional[threading.Thread] = None
        self._fps: float = 0.0
        self._frame_count: int = 0

    def start(self) -> None:
        """Open webcam and start background capture thread."""
        self._cap = cv2.VideoCapture(self.index, cv2.CAP_DSHOW)
        if not self._cap.isOpened():
            # Fallback without DSHOW
            self._cap = cv2.VideoCapture(self.index)
        if not self._cap.isOpened():
            raise RuntimeError(f"Cannot open webcam at index {self.index}.")

        self._cap.set(cv2.CAP_PROP_FRAME_WIDTH, self.width)
        self._cap.set(cv2.CAP_PROP_FRAME_HEIGHT, self.height)
        self._cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)  # minimize latency
        self._cap.set(cv2.CAP_PROP_FPS, 30)

        self._running = True
        self._thread = threading.Thread(target=self._capture_loop, daemon=True)
        self._thread.start()
        logger.info(f"Camera {self.index} started ({self.width}×{self.height})")

    def _capture_loop(self) -> None:
        t_last = time.perf_counter()
        while self._running:
            ret, frame = self._cap.read()
            if not ret:
                time.sleep(0.01)
                continue
            with self._lock:
                self._frame = frame
                self._frame_count += 1

            # FPS calculation (rolling)
            now = time.perf_counter()
            elapsed = now - t_last
            if elapsed > 0:
                self._fps = 0.9 * self._fps + 0.1 * (1.0 / elapsed)
            t_last = now

    def read(self) -> Optional[np.ndarray]:
        """Return the most recent captured frame."""
        with self._lock:
            if self._frame is None:
                return None
            return self._frame.copy()

    def stop(self) -> None:
        self._running = False
        if self._thread:
            self._thread.join(timeout=2.0)
        if self._cap:
            self._cap.release()
        logger.info("Camera stopped.")

    @property
    def fps(self) -> float:
        return round(self._fps, 1)

    @property
    def frame_count(self) -> int:
        return self._frame_count

    @property
    def is_running(self) -> bool:
        return self._running


# Module-level camera instance (for backend local capture mode)
camera = Camera(index=0)
