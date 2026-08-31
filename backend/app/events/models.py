"""
events/models.py — Event and Evidence data structures.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional


@dataclass
class EvidenceFile:
    """A single evidence file (image or video) with integrity hash."""
    filename: str
    path: str
    sha256: str
    file_type: str  # "image" | "video"
    size_bytes: int = 0

    def to_dict(self) -> dict:
        return {
            "filename": self.filename,
            "path": self.path,
            "sha256": self.sha256,
            "file_type": self.file_type,
            "size_bytes": self.size_bytes,
        }


@dataclass
class MatchEvent:
    """A single watchlist match event with evidence."""
    __pydantic_config__ = {"protected_namespaces": ()}

    event_id: str
    timestamp: str                    # ISO-8601
    channel_id: str
    channel_name: str
    subject_id: str
    subject_name: str
    similarity: float
    model_name: str
    status: str = "POTENTIAL_MATCH"
    reviewed: bool = False
    archived: bool = False

    # Evidence files
    images: list[EvidenceFile] = field(default_factory=list)
    video: Optional[EvidenceFile] = None
    evidence_dir: str = ""

    def to_dict(self) -> dict:
        return {
            "event_id": self.event_id,
            "timestamp": self.timestamp,
            "channel_id": self.channel_id,
            "channel_name": self.channel_name,
            "subject_id": self.subject_id,
            "subject_name": self.subject_name,
            "similarity": round(self.similarity, 4),
            "model_name": self.model_name,
            "status": self.status,
            "reviewed": self.reviewed,
            "archived": self.archived,
            "evidence_dir": self.evidence_dir,
            "images": [img.to_dict() for img in self.images],
            "video": self.video.to_dict() if self.video else None,
            "image_count": len(self.images),
        }
