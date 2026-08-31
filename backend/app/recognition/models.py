"""
recognition/models.py — Data structures for recognition results.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum
from typing import Optional

import numpy as np


class RecognitionStatus(str, Enum):
    IDLE = "IDLE"
    SCANNING = "SCANNING"
    FACE_DETECTED = "FACE_DETECTED"
    ANALYZING = "ANALYZING"
    POTENTIAL_MATCH = "POTENTIAL_MATCH"   # watchlist similarity above threshold
    UNKNOWN = "UNKNOWN"                   # face detected, no match
    NO_FACE = "NO_FACE"


@dataclass
class BBox:
    x: int
    y: int
    w: int
    h: int

    def to_list(self) -> list[int]:
        return [self.x, self.y, self.w, self.h]

    @classmethod
    def from_insightface(cls, bbox: np.ndarray) -> "BBox":
        x1, y1, x2, y2 = [int(v) for v in bbox]
        return cls(x=x1, y=y1, w=x2 - x1, h=y2 - y1)


@dataclass
class Landmark:
    points: list[list[float]]

    def to_list(self) -> list[list[float]]:
        return self.points


@dataclass
class FaceResult:
    bbox: BBox
    detection_score: float
    embedding: Optional[np.ndarray] = None
    landmarks: Optional[Landmark] = None

    # Recognition output
    identity: Optional[str] = None          # watchlist subject name
    identity_id: Optional[str] = None       # watchlist subject id
    similarity: float = 0.0
    top_similarity: float = 0.0            # raw top-1 FAISS score (before threshold gate)
    status: RecognitionStatus = RecognitionStatus.FACE_DETECTED
    track_id: Optional[str] = None

    def to_dict(self) -> dict:
        return {
            "bbox": self.bbox.to_list(),
            "detection_score": round(float(self.detection_score), 4),
            "landmarks": self.landmarks.to_list() if self.landmarks else None,
            "identity": self.identity,
            "identity_id": self.identity_id,
            "similarity": round(float(self.similarity), 4),
            "top_similarity": round(float(self.top_similarity), 4),
            "status": self.status.value,
            "track_id": self.track_id,
        }


@dataclass
class RecognitionFrame:
    __pydantic_config__ = {"protected_namespaces": ()}

    faces: list[FaceResult] = field(default_factory=list)
    fps: float = 0.0
    detection_ms: float = 0.0
    recognition_ms: float = 0.0
    faiss_ms: float = 0.0
    model_name: str = "buffalo_l"
    frame_index: int = 0
    channel_id: str = "CAM-01"

    def to_dict(self) -> dict:
        return {
            "faces": [f.to_dict() for f in self.faces],
            "fps": round(self.fps, 1),
            "detection_ms": round(self.detection_ms, 1),
            "recognition_ms": round(self.recognition_ms, 1),
            "faiss_ms": round(self.faiss_ms, 2),
            "model_name": self.model_name,
            "frame_index": self.frame_index,
            "face_count": len(self.faces),
            "channel_id": self.channel_id,
        }


@dataclass
class WatchlistSubject:
    """A person on the local watchlist (identified by reference images)."""
    id: str
    name: str
    notes: str = ""
    faiss_id: int = 0
    reference_count: int = 0
    created_at: str = ""
    thumbnail_path: Optional[str] = None
    enrolled_model: str = "buffalo_l"   # which InsightFace pack generated the embedding

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "notes": self.notes,
            "faiss_id": self.faiss_id,
            "reference_count": self.reference_count,
            "created_at": self.created_at,
            "thumbnail_path": self.thumbnail_path,
            "enrolled_model": self.enrolled_model,
        }


@dataclass
class RegisteredPerson:
    """Legacy — kept for backwards compatibility."""
    id: str
    name: str
    faiss_id: int = 0
    sample_count: int = 0
    created_at: str = ""

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "faiss_id": self.faiss_id,
            "sample_count": self.sample_count,
            "created_at": self.created_at,
        }
