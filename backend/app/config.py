"""
config.py — Central application configuration (plan2 update).

All tunable parameters live here. Edit this file to switch models,
adjust thresholds, change paths, etc.
"""

from pathlib import Path
from pydantic_settings import BaseSettings


# ── Paths ──────────────────────────────────────────────────────────────────
BASE_DIR = Path(__file__).parent.parent          # backend/
DATA_DIR = BASE_DIR / "data"
WATCHLIST_DIR = DATA_DIR / "watchlist"           # reference images per subject
EMBEDDINGS_DIR = DATA_DIR / "embeddings"         # per-person .npy embedding files
PEOPLE_JSON_PATH = DATA_DIR / "people.json"      # identity metadata
FAISS_INDEX_PATH = DATA_DIR / "faiss.index"
WATCHLIST_JSON_PATH = DATA_DIR / "watchlist.json"
EVIDENCE_DIR = BASE_DIR / "evidence"
MODELS_DIR = BASE_DIR / "models"                 # InsightFace downloads here


class Settings(BaseSettings):
    # ── Model ──────────────────────────────────────────────────────────────
    # Options: "buffalo_l" (accuracy) | "buffalo_s" (speed)
    active_model: str = "buffalo_l"
    insightface_root: str = str(MODELS_DIR)

    # ── Recognition ────────────────────────────────────────────────────────
    # Cosine similarity threshold for POTENTIAL_MATCH (0–1)
    # InsightFace buffalo_l ArcFace embeddings: same-person ~0.30–0.70, different ~0.10–0.25
    # Start at 0.30 and calibrate with /debug/similarity endpoint
    similarity_threshold: float = 0.30
    # Lowered from 0.75 → 0.50 to avoid dropping real faces in real-world webcam conditions
    min_detection_score: float = 0.50
    # Lowered for faster visual feedback (was 5/3 — too slow for live UI)
    stabilizer_window: int = 3
    stabilizer_min_votes: int = 2

    # ── Performance ────────────────────────────────────────────────────────
    # Run recognition on every frame (CPU-only; frontend throttles send rate instead)
    recognition_every_n_frames: int = 1
    max_faces: int = 5
    ws_jpeg_quality: int = 70

    # ── Evidence Capture ───────────────────────────────────────────────────
    # Number of still frames to capture on match event
    evidence_image_count: int = 4
    # Interval (ms) between evidence still captures
    evidence_image_interval_ms: int = 300
    # Rolling video buffer: seconds of footage kept before/after event
    video_buffer_pre_seconds: float = 5.0
    video_buffer_post_seconds: float = 5.0
    # Video codec for evidence clips
    video_codec: str = "mp4v"

    # ── Event Engine ───────────────────────────────────────────────────────
    # Event rate policy: retain at most two events for a subject in a rolling
    # two-hour window, with at least one hour between either event. Applies
    # across every camera channel so the same person cannot flood evidence.
    event_cooldown_seconds: int = 3600
    event_min_gap_seconds: int = 60 * 60
    event_subject_window_seconds: int = 2 * 60 * 60
    max_events_per_subject_window: int = 2

    # ── Retention / Privacy ────────────────────────────────────────────────
    evidence_retention_days: int = 30
    auto_delete_expired: bool = True
    require_delete_confirmation: bool = True

    # ── Camera ─────────────────────────────────────────────────────────────
    default_camera_width: int = 1280
    default_camera_height: int = 720

    # ── API ────────────────────────────────────────────────────────────────
    host: str = "0.0.0.0"
    port: int = 8000
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]

    class Config:
        env_file = ".env"
        env_file_encoding = "utf-8"


settings = Settings()

# Ensure data directories exist on import
DATA_DIR.mkdir(parents=True, exist_ok=True)
WATCHLIST_DIR.mkdir(parents=True, exist_ok=True)
EMBEDDINGS_DIR.mkdir(parents=True, exist_ok=True)
EVIDENCE_DIR.mkdir(parents=True, exist_ok=True)
MODELS_DIR.mkdir(parents=True, exist_ok=True)
