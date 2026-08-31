"""
routes_watchlist.py — Watchlist CRUD + reference image upload endpoints.

POST /watchlist/subjects            → add subject (upload reference images)
GET  /watchlist/subjects            → list all subjects
GET  /watchlist/subjects/{id}       → get subject detail
DELETE /watchlist/subjects/{id}     → delete subject
POST /watchlist/subjects/{id}/images → add more reference images
GET  /watchlist/subjects/{id}/thumbnail → serve thumbnail image
"""

from __future__ import annotations

import logging
from typing import Optional

import cv2
import numpy as np
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse

from app.events.event_engine import event_engine
from app.recognition.engine import engine
from app.recognition.stabilizer import stabilizer
from app.watchlist.watchlist import watchlist

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/watchlist", tags=["watchlist"])


def _decode_image(data: bytes) -> Optional[np.ndarray]:
    arr = np.frombuffer(data, dtype=np.uint8)
    return cv2.imdecode(arr, cv2.IMREAD_COLOR)


@router.get("/subjects")
async def list_subjects():
    subjects = watchlist.list_subjects()
    return {
        "count": len(subjects),
        "subjects": [s.to_dict() for s in subjects],
    }


@router.get("/subjects/{subject_id}")
async def get_subject(subject_id: str):
    subj = watchlist.get_subject(subject_id)
    if not subj:
        raise HTTPException(404, f"Subject '{subject_id}' not found.")
    ref_images = watchlist.get_reference_images(subject_id)
    return {
        **subj.to_dict(),
        "reference_image_paths": [str(p) for p in ref_images],
    }


@router.post("/subjects")
async def add_subject(
    name: str = Form(...),
    notes: str = Form(default=""),
    images: list[UploadFile] = File(...),
):
    """Add a new watchlist subject with one or more reference images."""
    if not name.strip():
        raise HTTPException(400, "Name cannot be empty.")
    if not images:
        raise HTTPException(400, "At least one reference image is required.")
    if not engine.is_loaded:
        raise HTTPException(503, "Recognition engine not loaded.")

    frames: list[np.ndarray] = []
    for upload in images:
        raw = await upload.read()
        frame = _decode_image(raw)
        if frame is not None:
            frames.append(frame)

    if not frames:
        raise HTTPException(400, "Could not decode any of the uploaded images.")

    try:
        subject = watchlist.add_subject(
            name=name.strip(),
            notes=notes.strip(),
            image_frames=frames,
            engine=engine,
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    except Exception as exc:
        logger.error(f"Add subject error: {exc}", exc_info=True)
        raise HTTPException(500, str(exc))

    # Reset stabilizer + clear event cooldown so new subject fires immediately
    stabilizer.reset()
    event_engine.clear_cooldown(subject.id)
    logger.info(f"Stabilizer reset after enrolling '{name}'.")

    return {
        "message": f"Subject '{name}' added to watchlist.",
        "subject": subject.to_dict(),
    }


@router.post("/subjects/{subject_id}/images")
async def add_reference_images(
    subject_id: str,
    images: list[UploadFile] = File(...),
):
    """Add additional reference images to an existing subject."""
    if not watchlist.get_subject(subject_id):
        raise HTTPException(404, f"Subject '{subject_id}' not found.")
    if not engine.is_loaded:
        raise HTTPException(503, "Recognition engine not loaded.")

    frames: list[np.ndarray] = []
    for upload in images:
        raw = await upload.read()
        frame = _decode_image(raw)
        if frame is not None:
            frames.append(frame)

    if not frames:
        raise HTTPException(400, "No decodable images provided.")

    try:
        subject = watchlist.add_reference_images(subject_id, frames, engine)
    except ValueError as exc:
        raise HTTPException(400, str(exc))

    # Reset stabilizer so updated embedding is used immediately
    stabilizer.reset()

    return {
        "message": "Reference images added.",
        "subject": subject.to_dict(),
    }


@router.delete("/subjects/{subject_id}")
async def delete_subject(subject_id: str):
    ok = watchlist.delete_subject(subject_id)
    if not ok:
        raise HTTPException(404, f"Subject '{subject_id}' not found.")
    stabilizer.reset()
    return {"message": f"Subject '{subject_id}' deleted."}


@router.get("/subjects/{subject_id}/thumbnail")
async def get_thumbnail(subject_id: str):
    """Serve the first reference image as a thumbnail."""
    refs = watchlist.get_reference_images(subject_id)
    if not refs:
        raise HTTPException(404, "No reference images found.")
    return FileResponse(str(refs[0]), media_type="image/jpeg")


@router.get("/subjects/{subject_id}/images/{index}")
async def get_reference_image(subject_id: str, index: int):
    refs = watchlist.get_reference_images(subject_id)
    if index < 0 or index >= len(refs):
        raise HTTPException(404, "Image index out of range.")
    return FileResponse(str(refs[index]), media_type="image/jpeg")
