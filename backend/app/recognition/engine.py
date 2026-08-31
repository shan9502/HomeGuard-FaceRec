"""
recognition/engine.py — InsightFace FaceAnalysis wrapper.

Loads the model ONCE at startup. process_frame() is called every frame
and returns a list of FaceResult objects — one per detected face.

Key design decisions:
  - Model loaded in __init__, NOT per-frame (expensive!)
  - Embeddings are L2-normalized before returning
  - Low-quality / low-confidence detections are filtered
  - Multiple faces handled naturally (InsightFace returns a list)
  - No crash when no face is present
"""

from __future__ import annotations

import logging
import time
from typing import Optional

import cv2
import numpy as np

logger = logging.getLogger(__name__)

try:
    import insightface
    from insightface.app import FaceAnalysis
    INSIGHTFACE_AVAILABLE = True
except ImportError:
    INSIGHTFACE_AVAILABLE = False
    logger.error("InsightFace not installed. Run: pip install insightface")

from app.config import settings
from app.recognition.models import BBox, FaceResult, Landmark, RecognitionStatus


def _normalize(embedding: np.ndarray) -> np.ndarray:
    """L2-normalize an embedding vector."""
    norm = np.linalg.norm(embedding)
    if norm == 0:
        return embedding
    return embedding / norm


class RecognitionEngine:
    """
    Wraps InsightFace FaceAnalysis.

    Usage:
        engine = RecognitionEngine(model_name="buffalo_l")
        engine.load()
        results = engine.process_frame(bgr_frame)
    """

    def __init__(self, model_name: Optional[str] = None) -> None:
        self.model_name = model_name or settings.active_model
        self._app: Optional[FaceAnalysis] = None
        self._loaded = False
        self._load_time_ms = 0.0

    # ── Lifecycle ──────────────────────────────────────────────────────────

    def load(self) -> None:
        """Load InsightFace model. Call once at startup."""
        if not INSIGHTFACE_AVAILABLE:
            raise RuntimeError("InsightFace is not installed.")

        logger.info(f"Loading InsightFace model: {self.model_name}")
        t0 = time.perf_counter()

        self._app = FaceAnalysis(
            name=self.model_name,
            root=settings.insightface_root,
            providers=["CUDAExecutionProvider", "CPUExecutionProvider"],
        )
        # ctx_id=0 → GPU 0; ctx_id=-1 → CPU only
        self._app.prepare(ctx_id=0, det_size=(640, 640))

        # Warm up ONNX Runtime execution plan on first inference
        logger.info("Warming up execution plan (this may take a moment)...")
        try:
            dummy = np.zeros((640, 640, 3), dtype=np.uint8)
            # 1. Warm up detector
            self._app.get(dummy)
            
            # 2. Warm up embedding/recognition model
            from insightface.app.common import Face
            dummy_face = Face(
                bbox=np.array([0.0, 0.0, 100.0, 100.0], dtype=np.float32), 
                kps=np.array([[10, 10], [20, 10], [15, 15], [10, 20], [20, 20]], dtype=np.float32), 
                det_score=0.99
            )
            for taskname, model in self._app.models.items():
                if taskname != 'detection':
                    model.get(dummy, dummy_face)
                    
        except Exception as e:
            logger.warning(f"Engine warmup warning: {e}")

        self._load_time_ms = (time.perf_counter() - t0) * 1000
        self._loaded = True
        logger.info(
            f"Model '{self.model_name}' loaded in {self._load_time_ms:.0f} ms"
        )

    def unload(self) -> None:
        """Release model resources."""
        self._app = None
        self._loaded = False
        logger.info(f"Model '{self.model_name}' unloaded.")

    def switch_model(self, model_name: str) -> None:
        """Switch to a different model pack. Reloads."""
        logger.info(f"Switching model: {self.model_name} → {model_name}")
        self.unload()
        self.model_name = model_name
        self.load()

    @property
    def is_loaded(self) -> bool:
        return self._loaded

    @property
    def load_time_ms(self) -> float:
        return self._load_time_ms

    # ── Inference ──────────────────────────────────────────────────────────

    def process_frame(self, frame: np.ndarray) -> tuple[list[FaceResult], float]:
        """
        Run face detection + embedding extraction on one BGR frame.

        Returns:
            (list[FaceResult], inference_ms)
            List may be empty if no face detected or model not loaded.
        """
        if not self._loaded or self._app is None:
            return [], 0.0

        if frame is None or frame.size == 0:
            return [], 0.0

        t0 = time.perf_counter()
        try:
            faces = self._app.get(frame)
        except Exception as exc:
            logger.warning(f"InsightFace inference error: {exc}")
            return [], 0.0

        inference_ms = (time.perf_counter() - t0) * 1000

        results: list[FaceResult] = []
        for face in faces[:settings.max_faces]:
            det_score = float(face.det_score)
            if det_score < settings.min_detection_score:
                continue

            bbox = BBox.from_insightface(face.bbox)

            # Landmarks (5-point)
            landmarks = None
            if hasattr(face, "kps") and face.kps is not None:
                landmarks = Landmark(points=face.kps.tolist())

            # Embedding
            embedding = None
            if hasattr(face, "embedding") and face.embedding is not None:
                embedding = _normalize(face.embedding.copy())

            result = FaceResult(
                bbox=bbox,
                detection_score=det_score,
                embedding=embedding,
                landmarks=landmarks,
                status=RecognitionStatus.FACE_DETECTED,
            )
            results.append(result)

        return results, inference_ms

    def get_embedding(self, frame: np.ndarray) -> Optional[np.ndarray]:
        """
        Get normalized embedding for the first detected face in frame.
        Returns None if no face found or quality too low.
        """
        results, _ = self.process_frame(frame)
        for r in results:
            if r.embedding is not None:
                return r.embedding
        return None


# ── Singleton ──────────────────────────────────────────────────────────────
# Shared engine instance. Imported by routes and websocket handler.
engine = RecognitionEngine(model_name=settings.active_model)
