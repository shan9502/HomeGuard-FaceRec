"""
routes.py — REST API endpoints (updated with model options + debug).

Available InsightFace model packs:
  buffalo_l    → ResNet50 ArcFace, W600K_R50 — best accuracy (default)
  buffalo_s    → MobileNet0.5 — fast, lower accuracy
  antelopev2   → ResNet100 ArcFace — highest accuracy (heavier)
  buffalo_sc   → ResNet50 CosFace — alternative metric

Endpoints:
  GET  /health                → system status
  GET  /config                → current model + settings
  POST /config/model          → switch active model
  POST /config/threshold      → change similarity threshold live
  GET  /config/models         → list all available model options
  GET  /debug/similarity      → upload two images, get raw similarity score (diagnostic)
"""

from __future__ import annotations

import logging
from typing import Optional

import cv2
import numpy as np
from fastapi import APIRouter, File, Form, HTTPException, UploadFile

from app.config import settings
from app.recognition.engine import engine
from app.recognition.stabilizer import stabilizer
from app.watchlist.watchlist import watchlist

logger = logging.getLogger(__name__)
router = APIRouter()


# ── Available models ────────────────────────────────────────────────────────

MODEL_CATALOG = [
    {
        "id": "buffalo_l",
        "name": "BUFFALO_L",
        "description": "ResNet50 · ArcFace W600K · Best accuracy",
        "backbone": "ResNet50",
        "metric": "ArcFace",
        "speed": "medium",
        "recommended": True,
    },
    {
        "id": "antelopev2",
        "name": "ANTELOPE V2",
        "description": "ResNet100 · ArcFace · Highest accuracy (heavier)",
        "backbone": "ResNet100",
        "metric": "ArcFace",
        "speed": "slow",
        "recommended": False,
    },
    {
        "id": "buffalo_s",
        "name": "BUFFALO_S",
        "description": "MobileNet · ArcFace · Fast, lower accuracy",
        "backbone": "MobileNet0.5",
        "metric": "ArcFace",
        "speed": "fast",
        "recommended": False,
    },
    {
        "id": "buffalo_sc",
        "name": "BUFFALO_SC",
        "description": "ResNet50 · CosFace · Alternative metric",
        "backbone": "ResNet50",
        "metric": "CosFace",
        "speed": "medium",
        "recommended": False,
    },
]

VALID_MODEL_IDS = {m["id"] for m in MODEL_CATALOG}


# ── Health ──────────────────────────────────────────────────────────────────

@router.get("/health")
async def health():
    return {
        "status": "online",
        "model": engine.model_name,
        "model_loaded": engine.is_loaded,
        "load_time_ms": round(engine.load_time_ms, 1),
        "watchlist_count": watchlist.count,
        "similarity_threshold": settings.similarity_threshold,
    }


# ── Config ──────────────────────────────────────────────────────────────────

@router.get("/config")
async def get_config():
    """Return current live configuration including active model."""
    active_meta = next((m for m in MODEL_CATALOG if m["id"] == engine.model_name), None)
    return {
        "active_model": engine.model_name,
        "active_model_meta": active_meta,
        "similarity_threshold": settings.similarity_threshold,
        "stabilizer_window": settings.stabilizer_window,
        "stabilizer_min_votes": settings.stabilizer_min_votes,
        "min_detection_score": settings.min_detection_score,
        "event_cooldown_seconds": settings.event_cooldown_seconds,
        "model_loaded": engine.is_loaded,
        "load_time_ms": round(engine.load_time_ms, 1),
    }


@router.get("/config/models")
async def list_models():
    """Return all available InsightFace model packs."""
    return {
        "models": MODEL_CATALOG,
        "active": engine.model_name,
    }


@router.post("/config/model")
async def switch_model(model_name: str = Form(...)):
    """Hot-swap the InsightFace model. Blocks until new model is loaded."""
    if model_name not in VALID_MODEL_IDS:
        raise HTTPException(
            400,
            f"Unknown model '{model_name}'. Valid options: {sorted(VALID_MODEL_IDS)}"
        )
    if model_name == engine.model_name and engine.is_loaded:
        return {
            "message": f"Model '{model_name}' is already active.",
            "active_model": engine.model_name,
            "load_time_ms": round(engine.load_time_ms, 1),
        }
    try:
        import asyncio
        loop = asyncio.get_event_loop()
        await loop.run_in_executor(None, engine.switch_model, model_name)
        settings.active_model = model_name
        stabilizer.reset()
        logger.info(f"Model switched to '{model_name}'")
        
        # Re-extract embeddings for all watchlist subjects using the new model!
        await loop.run_in_executor(None, watchlist.re_extract_all_embeddings, engine)
        
        return {
            "message": f"Model switched to '{model_name}'.",
            "active_model": engine.model_name,
            "load_time_ms": round(engine.load_time_ms, 1),
        }
    except Exception as exc:
        logger.error(f"Model switch error: {exc}", exc_info=True)
        raise HTTPException(500, str(exc))


@router.post("/config/threshold")
async def set_threshold(threshold: float = Form(...)):
    """Change similarity threshold live (no restart needed)."""
    if not (0.0 <= threshold <= 1.0):
        raise HTTPException(400, "Threshold must be between 0.0 and 1.0")
    settings.similarity_threshold = threshold
    logger.info(f"Similarity threshold changed to {threshold}")
    return {"message": f"Threshold updated to {threshold}", "similarity_threshold": threshold}


# ── Debug ───────────────────────────────────────────────────────────────────

@router.post("/debug/similarity")
async def debug_similarity(
    image1: UploadFile = File(...),
    image2: UploadFile = File(...),
):
    """
    Upload two images and get the raw cosine similarity between their face embeddings.
    Use this to calibrate your similarity_threshold.
    """
    if not engine.is_loaded:
        raise HTTPException(503, "Recognition engine not loaded.")

    def _get_emb(raw: bytes) -> Optional[np.ndarray]:
        arr = np.frombuffer(raw, dtype=np.uint8)
        frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if frame is None:
            return None
        return engine.get_embedding(frame)

    raw1 = await image1.read()
    raw2 = await image2.read()

    emb1 = _get_emb(raw1)
    emb2 = _get_emb(raw2)

    if emb1 is None:
        raise HTTPException(400, "No face detected in image1.")
    if emb2 is None:
        raise HTTPException(400, "No face detected in image2.")

    similarity = float(np.dot(emb1, emb2))

    return {
        "similarity": round(similarity, 4),
        "similarity_pct": f"{similarity * 100:.2f}%",
        "current_threshold": settings.similarity_threshold,
        "would_match": similarity >= settings.similarity_threshold,
        "interpretation": (
            "SAME_PERSON" if similarity > 0.6
            else "LIKELY_SAME" if similarity > 0.4
            else "UNCERTAIN" if similarity > 0.25
            else "DIFFERENT_PERSON"
        ),
        "model": engine.model_name,
    }
