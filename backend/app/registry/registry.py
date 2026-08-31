"""
registry/registry.py — Local identity registry.

Manages:
  - people.json (identity metadata)
  - embeddings/*.npy (one per person — averaged across registration samples)
  - FAISS index (via matcher)

Registration workflow:
  1. Capture N frames from webcam
  2. Extract embeddings via engine
  3. Filter low-quality samples
  4. Average + normalize embeddings
  5. Store .npy file + FAISS entry + JSON record

Deletion workflow:
  1. Remove from people.json
  2. Remove .npy file
  3. Rebuild FAISS index from remaining .npy files (no in-place deletion in IndexFlatIP)
"""

from __future__ import annotations

import json
import logging
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

import numpy as np

from app.config import (
    EMBEDDINGS_DIR,
    PEOPLE_JSON_PATH,
    settings,
)
from app.recognition.matcher import matcher
from app.recognition.models import RegisteredPerson

logger = logging.getLogger(__name__)


def _normalize(v: np.ndarray) -> np.ndarray:
    norm = np.linalg.norm(v)
    return v / norm if norm > 0 else v


class IdentityRegistry:
    """
    Thread-safe identity registry backed by flat files + FAISS.
    """

    def __init__(self) -> None:
        self._people: dict[str, RegisteredPerson] = {}  # id → person
        # Sequential FAISS index → person id
        self._faiss_id_to_person_id: dict[int, str] = {}
        self._loaded = False

    # ── Lifecycle ──────────────────────────────────────────────────────────

    def load(self) -> None:
        """Load people.json and rebuild FAISS index from .npy files."""
        self._people = {}
        self._faiss_id_to_person_id = {}

        if PEOPLE_JSON_PATH.exists():
            with open(PEOPLE_JSON_PATH, "r", encoding="utf-8") as f:
                data = json.load(f)
            for record in data:
                p = RegisteredPerson(**record)
                self._people[p.id] = p
            logger.info(f"Loaded {len(self._people)} identities from {PEOPLE_JSON_PATH}")
        else:
            logger.info("No people.json found — starting fresh registry.")

        # Rebuild FAISS index
        self._rebuild_faiss()
        self._loaded = True

    def _rebuild_faiss(self) -> None:
        """Rebuild FAISS index sequentially from .npy embedding files."""
        embeddings: list[np.ndarray] = []
        self._faiss_id_to_person_id = {}

        # Sort people by faiss_id to maintain consistent order
        sorted_people = sorted(self._people.values(), key=lambda p: p.faiss_id)

        for seq_idx, person in enumerate(sorted_people):
            npy_path = EMBEDDINGS_DIR / f"{person.id}.npy"
            if npy_path.exists():
                emb = np.load(str(npy_path))
                embeddings.append(_normalize(emb))
                self._faiss_id_to_person_id[seq_idx] = person.id
                # Update faiss_id to match sequential index
                person.faiss_id = seq_idx
            else:
                logger.warning(f"Embedding file missing for {person.name} ({person.id})")

        matcher.rebuild_from_embeddings(embeddings)
        logger.info(f"FAISS index rebuilt with {len(embeddings)} entries")

    def _save_people_json(self) -> None:
        with open(PEOPLE_JSON_PATH, "w", encoding="utf-8") as f:
            json.dump(
                [p.to_dict() for p in self._people.values()],
                f,
                indent=2,
                ensure_ascii=False,
            )

    # ── Registration ───────────────────────────────────────────────────────

    def register(
        self,
        name: str,
        embeddings: list[np.ndarray],
    ) -> RegisteredPerson:
        """
        Register a new identity.

        Args:
            name: Display name for this person.
            embeddings: List of normalized embedding vectors from registration samples.

        Returns:
            RegisteredPerson record.

        Raises:
            ValueError: If embeddings list is empty.
        """
        if not embeddings:
            raise ValueError("No embeddings provided for registration.")

        if len(embeddings) < 3:
            logger.warning(
                f"Only {len(embeddings)} samples for '{name}'. "
                "More samples → better accuracy."
            )

        # Average + normalize
        stacked = np.vstack([e.reshape(1, -1) for e in embeddings])
        avg_embedding = np.mean(stacked, axis=0)
        final_embedding = _normalize(avg_embedding)

        # Create identity record
        person_id = str(uuid.uuid4())
        faiss_seq_id = matcher.count  # will be the next sequential slot

        person = RegisteredPerson(
            id=person_id,
            name=name,
            faiss_id=faiss_seq_id,
            sample_count=len(embeddings),
            created_at=datetime.now(timezone.utc).isoformat(),
        )

        # Save embedding .npy
        npy_path = EMBEDDINGS_DIR / f"{person_id}.npy"
        np.save(str(npy_path), final_embedding)

        # Add to FAISS
        matcher.add(final_embedding, faiss_seq_id)
        self._faiss_id_to_person_id[faiss_seq_id] = person_id
        matcher.save()

        # Update registry
        self._people[person_id] = person
        self._save_people_json()

        logger.info(
            f"Registered '{name}' (id={person_id}, "
            f"samples={len(embeddings)}, faiss_id={faiss_seq_id})"
        )
        return person

    # ── Lookup ─────────────────────────────────────────────────────────────

    def identify(
        self,
        embedding: np.ndarray,
    ) -> tuple[Optional[str], Optional[str], float]:
        """
        Search FAISS for the nearest identity.

        Returns:
            (person_id, name, similarity)
            similarity is the cosine similarity score [0, 1].
            Returns (None, None, 0.0) if no match above threshold.
        """
        indices, similarities, _ = matcher.search(embedding, top_k=1)

        if not indices:
            return None, None, 0.0

        top_idx = indices[0]
        top_sim = similarities[0]

        if top_sim < settings.similarity_threshold:
            return None, None, float(top_sim)

        person_id = self._faiss_id_to_person_id.get(top_idx)
        if person_id is None:
            return None, None, float(top_sim)

        person = self._people.get(person_id)
        if person is None:
            return None, None, float(top_sim)

        return person_id, person.name, float(top_sim)

    def identify_with_faiss_time(
        self,
        embedding: np.ndarray,
    ) -> tuple[Optional[str], Optional[str], float, float]:
        """Same as identify() but also returns faiss_ms."""
        indices, similarities, faiss_ms = matcher.search(embedding, top_k=1)

        if not indices:
            return None, None, 0.0, faiss_ms

        top_idx = indices[0]
        top_sim = float(similarities[0])

        if top_sim < settings.similarity_threshold:
            return None, None, top_sim, faiss_ms

        person_id = self._faiss_id_to_person_id.get(top_idx)
        if not person_id:
            return None, None, top_sim, faiss_ms

        person = self._people.get(person_id)
        if not person:
            return None, None, top_sim, faiss_ms

        return person_id, person.name, top_sim, faiss_ms

    # ── CRUD ───────────────────────────────────────────────────────────────

    def list_people(self) -> list[RegisteredPerson]:
        return list(self._people.values())

    def get_person(self, person_id: str) -> Optional[RegisteredPerson]:
        return self._people.get(person_id)

    def delete(self, person_id: str) -> bool:
        """
        Delete an identity. Rebuilds FAISS index (required for IndexFlatIP).
        Returns True if deleted, False if not found.
        """
        if person_id not in self._people:
            return False

        person = self._people.pop(person_id)

        # Remove .npy file
        npy_path = EMBEDDINGS_DIR / f"{person_id}.npy"
        if npy_path.exists():
            npy_path.unlink()

        # Persist JSON
        self._save_people_json()

        # Rebuild FAISS (required — no in-place deletion in IndexFlatIP)
        self._rebuild_faiss()
        matcher.save()

        logger.info(f"Deleted identity '{person.name}' (id={person_id})")
        return True

    @property
    def count(self) -> int:
        return len(self._people)

    @property
    def is_loaded(self) -> bool:
        return self._loaded


# ── Singleton ──────────────────────────────────────────────────────────────
registry = IdentityRegistry()
