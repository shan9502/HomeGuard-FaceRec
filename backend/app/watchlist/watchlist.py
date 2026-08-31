"""
watchlist/watchlist.py — Local watchlist management.

Replaces the simple registry from plan1.
Key change: subjects are added by uploading reference IMAGES
(not webcam streaming). Multiple images per subject supported.

Storage:
  data/watchlist.json          → subject metadata
  data/watchlist/{subject_id}/ → reference image files + .npy embedding
  data/faiss.index             → FAISS IndexFlatIP
"""

from __future__ import annotations

import json
import logging
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

import cv2
import numpy as np

from app.config import FAISS_INDEX_PATH, WATCHLIST_DIR, WATCHLIST_JSON_PATH, settings
from app.recognition.matcher import matcher
from app.recognition.models import WatchlistSubject

logger = logging.getLogger(__name__)


def _normalize(v: np.ndarray) -> np.ndarray:
    n = np.linalg.norm(v)
    return v / n if n > 0 else v


class WatchlistManager:
    """
    Manages the local watchlist of known subjects.

    Each subject can have multiple reference images. Their embeddings
    are averaged and normalized to produce a single FAISS entry.
    """

    def __init__(self) -> None:
        self._subjects: dict[str, WatchlistSubject] = {}
        self._faiss_id_to_subject_id: dict[int, str] = {}
        self._lock = threading.Lock()
        self._loaded = False

    # ── Lifecycle ──────────────────────────────────────────────────────────

    def load(self) -> None:
        """Load watchlist.json and rebuild FAISS from .npy files."""
        self._subjects = {}
        self._faiss_id_to_subject_id = {}

        if WATCHLIST_JSON_PATH.exists():
            with open(WATCHLIST_JSON_PATH, "r", encoding="utf-8-sig") as f:
                data = json.load(f)
            for record in data:
                s = WatchlistSubject(**{
                    k: v for k, v in record.items()
                    if k in WatchlistSubject.__dataclass_fields__
                })
                self._subjects[s.id] = s
            logger.info(f"Loaded {len(self._subjects)} watchlist subjects")
        else:
            logger.info("No watchlist.json found — empty watchlist.")

        self._rebuild_faiss()
        self._loaded = True

    def _rebuild_faiss(self) -> None:
        embeddings: list[np.ndarray] = []
        self._faiss_id_to_subject_id = {}

        sorted_subjects = sorted(self._subjects.values(), key=lambda s: s.faiss_id)
        for seq_idx, subj in enumerate(sorted_subjects):
            npy_path = WATCHLIST_DIR / subj.id / "embedding.npy"
            if npy_path.exists():
                emb = np.load(str(npy_path))
                embeddings.append(_normalize(emb))
                self._faiss_id_to_subject_id[seq_idx] = subj.id
                subj.faiss_id = seq_idx
            else:
                logger.warning(f"Embedding missing for watchlist subject {subj.name}")

        matcher.rebuild_from_embeddings(embeddings)
        logger.info(f"FAISS rebuilt: {len(embeddings)} watchlist subjects")

    def _save_json(self) -> None:
        with open(WATCHLIST_JSON_PATH, "w", encoding="utf-8") as f:
            json.dump(
                [s.to_dict() for s in self._subjects.values()],
                f, indent=2, ensure_ascii=False,
            )

    # ── Add Subject ────────────────────────────────────────────────────────

    def add_subject(
        self,
        name: str,
        notes: str,
        image_frames: list[np.ndarray],  # BGR OpenCV frames containing the face
        engine,                           # RecognitionEngine for embedding
    ) -> WatchlistSubject:
        """
        Add a new watchlist subject from one or more reference images.

        Steps:
          1. Detect face + extract embedding from each image
          2. Validate (at least 1 good embedding)
          3. Average + normalize embeddings
          4. Save images as JPEG thumbnails
          5. Save averaged embedding as .npy
          6. Add to FAISS
          7. Update watchlist.json
        """
        if not image_frames:
            raise ValueError("No reference images provided.")

        embeddings: list[np.ndarray] = []
        for frame in image_frames:
            emb = engine.get_embedding(frame)
            if emb is not None:
                embeddings.append(emb)

        if not embeddings:
            raise ValueError(
                "No face detected in any reference image. "
                "Please use clear, well-lit photos with the face visible."
            )

        # Average + normalize
        avg_emb = _normalize(np.mean(np.vstack([e.reshape(1, -1) for e in embeddings]), axis=0))

        # Create subject directory
        subject_id = str(uuid.uuid4())
        subj_dir = WATCHLIST_DIR / subject_id
        subj_dir.mkdir(parents=True, exist_ok=True)

        # Save reference images
        thumbnail_path: Optional[str] = None
        for i, frame in enumerate(image_frames[:8]):  # limit to 8 references
            img_path = subj_dir / f"ref_{i+1:02d}.jpg"
            cv2.imwrite(str(img_path), frame, [cv2.IMWRITE_JPEG_QUALITY, 90])
            if i == 0:
                thumbnail_path = str(img_path)

        # Save embedding
        np.save(str(subj_dir / "embedding.npy"), avg_emb)

        # Create subject record
        faiss_seq_id = matcher.count
        subject = WatchlistSubject(
            id=subject_id,
            name=name,
            notes=notes,
            faiss_id=faiss_seq_id,
            reference_count=len(embeddings),
            created_at=datetime.now(timezone.utc).isoformat(),
            thumbnail_path=thumbnail_path,
        )

        # Add to FAISS
        matcher.add(avg_emb, faiss_seq_id)
        self._faiss_id_to_subject_id[faiss_seq_id] = subject_id
        matcher.save()

        with self._lock:
            self._subjects[subject_id] = subject
            self._save_json()

        logger.info(
            f"Watchlist subject added: '{name}' (id={subject_id}, "
            f"refs={len(embeddings)}, faiss_id={faiss_seq_id})"
        )
        return subject

    def add_reference_images(
        self,
        subject_id: str,
        image_frames: list[np.ndarray],
        engine,
    ) -> WatchlistSubject:
        """Add additional reference images to an existing subject."""
        subj = self._subjects.get(subject_id)
        if subj is None:
            raise ValueError(f"Subject {subject_id} not found.")

        new_embeddings: list[np.ndarray] = []
        for frame in image_frames:
            emb = engine.get_embedding(frame)
            if emb is not None:
                new_embeddings.append(emb)

        if not new_embeddings:
            raise ValueError("No face detected in reference images.")

        # Load existing embedding and combine
        subj_dir = WATCHLIST_DIR / subject_id
        existing_npy = subj_dir / "embedding.npy"
        if existing_npy.exists():
            old_emb = np.load(str(existing_npy))
            all_embs = [old_emb] + new_embeddings
        else:
            all_embs = new_embeddings

        avg_emb = _normalize(np.mean(np.vstack([e.reshape(1, -1) for e in all_embs]), axis=0))

        # Save additional images
        existing_refs = len(list(subj_dir.glob("ref_*.jpg")))
        for i, frame in enumerate(image_frames[:8]):
            img_path = subj_dir / f"ref_{existing_refs + i + 1:02d}.jpg"
            cv2.imwrite(str(img_path), frame, [cv2.IMWRITE_JPEG_QUALITY, 90])

        np.save(str(existing_npy), avg_emb)
        subj.reference_count += len(new_embeddings)

        with self._lock:
            self._save_json()

        # Rebuild FAISS with updated embedding
        self._rebuild_faiss()
        matcher.save()

        return subj

    def re_extract_all_embeddings(self, engine) -> None:
        """
        Re-extract embeddings for all subjects using the provided engine.
        Useful when switching to a different recognition model.
        """
        logger.info(f"Re-extracting embeddings for {len(self._subjects)} subjects...")
        updated_count = 0

        for subj in self._subjects.values():
            subj_dir = WATCHLIST_DIR / subj.id
            ref_images = sorted(subj_dir.glob("ref_*.jpg"))
            if not ref_images:
                continue

            new_embeddings = []
            for img_path in ref_images:
                frame = cv2.imread(str(img_path))
                if frame is not None:
                    emb = engine.get_embedding(frame)
                    if emb is not None:
                        new_embeddings.append(emb)

            if new_embeddings:
                avg_emb = _normalize(np.mean(np.vstack([e.reshape(1, -1) for e in new_embeddings]), axis=0))
                np.save(str(subj_dir / "embedding.npy"), avg_emb)
                updated_count += 1
            else:
                logger.warning(f"Failed to re-extract any faces for subject {subj.name} with new model.")

        if updated_count > 0:
            self._rebuild_faiss()
            matcher.save()
            logger.info(f"Successfully re-extracted embeddings for {updated_count} subjects.")

    # ── Lookup ─────────────────────────────────────────────────────────────

    def identify(
        self, embedding: np.ndarray
    ) -> tuple[Optional[str], Optional[str], float, float]:
        """
        Search FAISS for nearest watchlist subject.
        Returns (subject_id, name, similarity, faiss_ms).
        """
        indices, similarities, faiss_ms = matcher.search(embedding, top_k=1)

        if not indices:
            return None, None, 0.0, faiss_ms

        top_idx = indices[0]
        top_sim = float(similarities[0])

        if top_sim < settings.similarity_threshold:
            return None, None, top_sim, faiss_ms

        subject_id = self._faiss_id_to_subject_id.get(top_idx)
        if not subject_id:
            return None, None, top_sim, faiss_ms

        subj = self._subjects.get(subject_id)
        if not subj:
            return None, None, top_sim, faiss_ms

        return subject_id, subj.name, top_sim, faiss_ms

    # ── CRUD ───────────────────────────────────────────────────────────────

    def list_subjects(self) -> list[WatchlistSubject]:
        return list(self._subjects.values())

    def get_subject(self, subject_id: str) -> Optional[WatchlistSubject]:
        return self._subjects.get(subject_id)

    def get_reference_images(self, subject_id: str) -> list[Path]:
        subj_dir = WATCHLIST_DIR / subject_id
        return sorted(subj_dir.glob("ref_*.jpg")) if subj_dir.exists() else []

    def delete_subject(self, subject_id: str) -> bool:
        if subject_id not in self._subjects:
            return False

        subj = self._subjects.pop(subject_id)

        # Remove files
        import shutil
        subj_dir = WATCHLIST_DIR / subject_id
        if subj_dir.exists():
            shutil.rmtree(subj_dir)

        with self._lock:
            self._save_json()

        self._rebuild_faiss()
        matcher.save()

        logger.info(f"Watchlist subject deleted: '{subj.name}' ({subject_id})")
        return True

    @property
    def count(self) -> int:
        return len(self._subjects)

    @property
    def is_loaded(self) -> bool:
        return self._loaded


# Module-level singleton
watchlist = WatchlistManager()
