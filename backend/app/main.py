"""
main.py — FastAPI application entry point (plan2 update).

Startup sequence:
  1. Load FAISS index + watchlist
  2. Load InsightFace recognition engine
  3. Initialize camera channels
  4. Load event engine
  5. Register REST routes and WebSocket endpoint
"""

from __future__ import annotations

import logging
import sys
import os
from pathlib import Path

# ── CUDA DLL Injection (Windows) ───────────────────────────────────────────
# Enables ONNX Runtime to use CUDA pip packages without a system installation
try:
    if os.name == "nt":
        for _p in sys.path:
            _nvidia_dir = Path(_p) / "nvidia"
            if _nvidia_dir.exists() and _nvidia_dir.is_dir():
                _libs = ["cudnn", "cublas", "cuda_runtime", "cufft", "curand", "cusolver", "cusparse"]
                for _lib in _libs:
                    _bin_path = _nvidia_dir / _lib / "bin"
                    if _bin_path.exists():
                        os.add_dll_directory(str(_bin_path))
                        os.environ["PATH"] = str(_bin_path) + os.pathsep + os.environ.get("PATH", "")
except Exception:
    pass

from contextlib import asynccontextmanager

import uvicorn
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.recognition.engine import engine
from app.recognition.matcher import matcher
from app.watchlist.watchlist import watchlist
from app.events.event_engine import event_engine
from app.channels.channel_manager import channel_manager, DEFAULT_CHANNEL
from app.routes import router as base_router
from app.routes_watchlist import router as watchlist_router
from app.routes_events import router as events_router
from app.routes_channels import router as channels_router
from app.websocket import recognize_websocket

# ── Logging ────────────────────────────────────────────────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s  %(levelname)-8s  %(name)s — %(message)s",
    handlers=[logging.StreamHandler(sys.stdout)],
)
logger = logging.getLogger(__name__)


# ── Lifespan ───────────────────────────────────────────────────────────────

@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("=" * 60)
    logger.info("  [Nano] FACE RECOGNITION SYSTEM — STARTING")
    logger.info("=" * 60)

    # 1. Load FAISS + watchlist
    logger.info("Loading FAISS index...")
    matcher.load()
    logger.info("Loading watchlist...")
    watchlist.load()
    logger.info(f"Watchlist: {watchlist.count} subjects")

    # 2. Load recognition model
    logger.info(f"Loading model: {settings.active_model}")
    try:
        engine.load()
        logger.info(f"Engine ready — {engine.model_name}, load={engine.load_time_ms:.0f}ms")
    except Exception as exc:
        logger.error(f"Engine load failed: {exc}")

    # 3. Initialize default camera channel
    logger.info("Starting camera channels...")
    channel_manager.add_channel(DEFAULT_CHANNEL, autostart=False)

    # 4. Load event engine
    logger.info("Loading event history...")
    event_engine.load()
    logger.info(f"Events loaded: {event_engine.count}")

    logger.info("=" * 60)
    logger.info(f"  API:  http://{settings.host}:{settings.port}")
    logger.info(f"  Docs: http://{settings.host}:{settings.port}/docs")
    logger.info(f"  WS:   ws://{settings.host}:{settings.port}/ws/recognize")
    logger.info("=" * 60)

    yield

    # Shutdown
    logger.info("Shutting down...")
    channel_manager.stop_all()
    engine.unload()
    matcher.save()
    logger.info("Goodbye.")


# ── App ────────────────────────────────────────────────────────────────────

app = FastAPI(
    title="[Nano] Face Recognition API",
    version="2.0.0",
    description="Offline watchlist-based face recognition with evidence capture.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(base_router)
app.include_router(watchlist_router)
app.include_router(events_router)
app.include_router(channels_router)
app.add_api_websocket_route("/ws/recognize", recognize_websocket)


if __name__ == "__main__":
    uvicorn.run(
        "app.main:app",
        host=settings.host,
        port=settings.port,
        reload=False,
        log_level="info",
    )
