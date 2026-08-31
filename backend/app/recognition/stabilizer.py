"""
recognition/stabilizer.py — Temporal stabilization for recognition results.

Problem it solves:
  Frame 1 → Unknown
  Frame 2 → Sanoobar
  Frame 3 → Alex        ← noise / blur / partial occlusion
  Frame 4 → Sanoobar

Solution:
  Maintain a rolling window of predictions per face track.
  Only emit a recognition result when enough frames agree.

Simple implementation: no tracking ID needed at this stage.
Uses the face bounding box center to roughly associate faces across frames.
"""

from __future__ import annotations

import logging
from collections import deque, Counter
from dataclasses import dataclass, field
from typing import Optional

import numpy as np

from app.config import settings
from app.recognition.models import FaceResult, RecognitionStatus

logger = logging.getLogger(__name__)

# Maximum distance (pixels) between face centers to consider the same track
TRACKING_DISTANCE_PX = 80


@dataclass
class FaceTrack:
    """Rolling window of predictions for a single face track."""
    center_x: float
    center_y: float
    predictions: deque = field(default_factory=lambda: deque(maxlen=settings.stabilizer_window))
    similarities: deque = field(default_factory=lambda: deque(maxlen=settings.stabilizer_window))

    def update(self, identity: Optional[str], similarity: float) -> None:
        self.predictions.append(identity)
        self.similarities.append(similarity)

    def stable_result(self) -> tuple[Optional[str], float, bool]:
        """
        Returns (identity, avg_similarity, is_stable).
        is_stable = True when enough frames agree on the same identity.
        """
        if len(self.predictions) < settings.stabilizer_min_votes:
            return None, 0.0, False

        counter = Counter(self.predictions)
        most_common, count = counter.most_common(1)[0]

        if count >= settings.stabilizer_min_votes:
            # Average similarity for the winning identity
            win_sims = [
                s for p, s in zip(self.predictions, self.similarities)
                if p == most_common
            ]
            avg_sim = float(np.mean(win_sims)) if win_sims else 0.0
            return most_common, avg_sim, True

        return None, 0.0, False

    def distance_to(self, cx: float, cy: float) -> float:
        return float(np.sqrt((self.center_x - cx) ** 2 + (self.center_y - cy) ** 2))


class TemporalStabilizer:
    """
    Manages face tracks and applies temporal smoothing to recognition output.

    Usage:
        stabilizer = TemporalStabilizer()
        stable_results = stabilizer.update(face_results)
    """

    def __init__(self) -> None:
        self._tracks: list[FaceTrack] = []

    def update(self, faces: list[FaceResult]) -> list[FaceResult]:
        """
        Assign each detected face to a track and apply stabilization.
        Returns the same faces with stabilized identity/status fields.
        """
        if not faces:
            # Age tracks — stale tracks die naturally (deque slides away old data)
            return faces

        updated: list[FaceResult] = []
        matched_track_indices: set[int] = set()

        for face in faces:
            # Face center
            cx = face.bbox.x + face.bbox.w / 2
            cy = face.bbox.y + face.bbox.h / 2

            # Find nearest existing track
            track_idx = self._find_nearest_track(cx, cy, matched_track_indices)

            if track_idx is None:
                # New track
                track = FaceTrack(center_x=cx, center_y=cy)
                self._tracks.append(track)
                track_idx = len(self._tracks) - 1
            else:
                # Update track center (EMA)
                t = self._tracks[track_idx]
                t.center_x = 0.7 * t.center_x + 0.3 * cx
                t.center_y = 0.7 * t.center_y + 0.3 * cy

            matched_track_indices.add(track_idx)
            track = self._tracks[track_idx]
            track.update(face.identity, face.similarity)

            # Apply stabilized result
            stable_id, stable_sim, is_stable = track.stable_result()
            if is_stable and stable_id is not None:
                face.identity = stable_id
                face.similarity = stable_sim
                face.status = RecognitionStatus.POTENTIAL_MATCH
            elif is_stable and stable_id is None:
                face.status = RecognitionStatus.UNKNOWN

            updated.append(face)

        # Prune tracks that weren't matched in this frame (simple, no timeout needed)
        if len(self._tracks) > settings.max_faces * 2:
            self._tracks = [
                t for i, t in enumerate(self._tracks)
                if i in matched_track_indices
            ]

        return updated

    def _find_nearest_track(
        self,
        cx: float,
        cy: float,
        excluded: set[int],
    ) -> Optional[int]:
        best_idx = None
        best_dist = float("inf")
        for i, track in enumerate(self._tracks):
            if i in excluded:
                continue
            d = track.distance_to(cx, cy)
            if d < TRACKING_DISTANCE_PX and d < best_dist:
                best_dist = d
                best_idx = i
        return best_idx

    def reset(self) -> None:
        self._tracks.clear()


# Module-level singleton
stabilizer = TemporalStabilizer()
