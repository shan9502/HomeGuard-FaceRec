"""
recognition/matcher.py — FAISS-based identity search.

Uses IndexFlatIP (inner product on normalized vectors = cosine similarity).
Simple, fast, no external servers required.

Design:
  - Embeddings must be L2-normalized before insertion (done in engine.py)
  - faiss.index is persisted to disk
  - Thread-safe via threading.Lock (single process, multiple async tasks)
"""

from __future__ import annotations

import logging
import threading
import time
from pathlib import Path
from typing import Optional

import numpy as np

logger = logging.getLogger(__name__)

try:
    import faiss
    FAISS_AVAILABLE = True
except ImportError:
    FAISS_AVAILABLE = False
    logger.error("FAISS not installed. Run: pip install faiss-cpu")


EMBEDDING_DIM = 512  # InsightFace buffalo models produce 512-dim embeddings


class FaissMatcher:
    """
    FAISS IndexFlatIP wrapper for local identity search.

    Usage:
        matcher = FaissMatcher(index_path)
        matcher.load()
        result = matcher.search(embedding, top_k=1)
    """

    def __init__(self, index_path: Path) -> None:
        self.index_path = index_path
        self._index: Optional[object] = None
        self._lock = threading.Lock()
        self._count = 0

    # ── Lifecycle ──────────────────────────────────────────────────────────

    def load(self) -> None:
        """Load existing index from disk, or create a new empty one."""
        if not FAISS_AVAILABLE:
            raise RuntimeError("FAISS is not installed.")

        with self._lock:
            if self.index_path.exists():
                logger.info(f"Loading FAISS index from {self.index_path}")
                self._index = faiss.read_index(str(self.index_path))
                self._count = self._index.ntotal
                logger.info(f"FAISS index loaded: {self._count} vectors")
            else:
                logger.info("Creating new FAISS IndexFlatIP")
                self._index = faiss.IndexFlatIP(EMBEDDING_DIM)
                self._count = 0

    def save(self) -> None:
        """Persist FAISS index to disk."""
        if self._index is None:
            return
        with self._lock:
            self.index_path.parent.mkdir(parents=True, exist_ok=True)
            faiss.write_index(self._index, str(self.index_path))
            logger.info(f"FAISS index saved: {self._count} vectors → {self.index_path}")

    def add(self, embedding: np.ndarray, faiss_id: int) -> None:
        """
        Add a single normalized embedding to the index.

        faiss_id maps to the RegisteredPerson's faiss_id field.
        IndexFlatIP does not support direct ID assignment, so we use
        IndexIDMap to wrap it when adding with custom IDs.
        """
        if self._index is None:
            raise RuntimeError("FAISS index not loaded. Call load() first.")

        vec = embedding.reshape(1, -1).astype(np.float32)
        with self._lock:
            self._index.add(vec)
            self._count += 1

    def add_with_id(self, embedding: np.ndarray, faiss_id: int) -> None:
        """Add embedding with an explicit ID (requires IndexIDMap wrapper)."""
        self.add(embedding, faiss_id)  # sequential IDs match faiss_id by position

    def search(
        self,
        embedding: np.ndarray,
        top_k: int = 1,
    ) -> tuple[list[int], list[float], float]:
        """
        Search for nearest neighbors.

        Returns:
            (indices, similarities, search_ms)
            indices: FAISS sequential IDs of matches (map to people registry)
            similarities: cosine similarity scores [0, 1]
            search_ms: time taken in milliseconds
        """
        if self._index is None or self._count == 0:
            return [], [], 0.0

        vec = embedding.reshape(1, -1).astype(np.float32)
        k = min(top_k, self._count)

        t0 = time.perf_counter()
        with self._lock:
            similarities, indices = self._index.search(vec, k)
        search_ms = (time.perf_counter() - t0) * 1000

        sims = similarities[0].tolist()
        idxs = indices[0].tolist()

        # Filter out invalid results (-1 means FAISS found no match)
        valid = [(i, s) for i, s in zip(idxs, sims) if i >= 0]
        if not valid:
            return [], [], search_ms

        idxs_out, sims_out = zip(*valid)
        return list(idxs_out), list(sims_out), search_ms

    def remove_at(self, faiss_sequential_id: int) -> None:
        """
        Remove a vector by its sequential index position.
        Note: IndexFlatIP does not support in-place deletion.
        Rebuild index from remaining vectors.
        """
        # Rebuild is handled in registry.py after deletion
        pass

    def rebuild_from_embeddings(self, embeddings: list[np.ndarray]) -> None:
        """Rebuild the FAISS index from scratch with the given embeddings."""
        if not FAISS_AVAILABLE:
            return

        with self._lock:
            self._index = faiss.IndexFlatIP(EMBEDDING_DIM)
            if embeddings:
                matrix = np.vstack([e.reshape(1, -1) for e in embeddings]).astype(np.float32)
                self._index.add(matrix)
            self._count = self._index.ntotal
        logger.info(f"FAISS index rebuilt: {self._count} vectors")

    @property
    def count(self) -> int:
        return self._count

    @property
    def is_loaded(self) -> bool:
        return self._index is not None


# ── Singleton ──────────────────────────────────────────────────────────────
from app.config import FAISS_INDEX_PATH
matcher = FaissMatcher(FAISS_INDEX_PATH)
