"""
routes_channels.py — Camera channel management endpoints.

GET  /channels           → list all channels + status
POST /channels           → add a new channel
DELETE /channels/{id}    → remove a channel
POST /channels/{id}/start → start a stopped channel
POST /channels/{id}/stop  → stop a running channel
"""

from __future__ import annotations

import cv2
from fastapi import APIRouter, Form, HTTPException
from fastapi.responses import Response

from app.channels.channel_manager import ChannelConfig, channel_manager

router = APIRouter(prefix="/channels", tags=["channels"])


@router.get("")
async def list_channels():
    return {
        "channels": channel_manager.list_channels(),
        "active_count": channel_manager.active_count,
    }


@router.post("")
async def add_channel(
    channel_id: str = Form(...),
    name: str = Form(...),
    source: str = Form(...),
    width: int = Form(default=1280),
    height: int = Form(default=720),
):
    if channel_manager.get_channel(channel_id):
        raise HTTPException(400, f"Channel '{channel_id}' already exists.")

    config = ChannelConfig(
        channel_id=channel_id,
        name=name,
        source=source,
        width=width,
        height=height,
    )
    ch = channel_manager.add_channel(config, autostart=True)
    return {
        "message": f"Channel '{channel_id}' added.",
        "channel": ch.status_dict(),
    }


@router.delete("/{channel_id}")
async def remove_channel(channel_id: str):
    ok = channel_manager.remove_channel(channel_id)
    if not ok:
        raise HTTPException(404, f"Channel '{channel_id}' not found.")
    return {"message": f"Channel '{channel_id}' removed."}


@router.post("/{channel_id}/start")
async def start_channel(channel_id: str):
    ch = channel_manager.get_channel(channel_id)
    if not ch:
        raise HTTPException(404, f"Channel '{channel_id}' not found.")
    ch.start()
    return {"message": f"Channel '{channel_id}' started.", "channel": ch.status_dict()}


@router.post("/{channel_id}/stop")
async def stop_channel(channel_id: str):
    ch = channel_manager.get_channel(channel_id)
    if not ch:
        raise HTTPException(404, f"Channel '{channel_id}' not found.")
    ch.stop()
    return {"message": f"Channel '{channel_id}' stopped.", "channel": ch.status_dict()}


@router.get("/{channel_id}/snapshot")
async def channel_snapshot(channel_id: str):
    """Serve the most recent channel frame for the local monitoring grid."""
    channel = channel_manager.get_channel(channel_id)
    if not channel:
        raise HTTPException(404, f"Channel '{channel_id}' not found.")
    frame = channel.read()
    if frame is None:
        raise HTTPException(503, "Camera has not produced a frame yet.")
    ok, encoded = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 75])
    if not ok:
        raise HTTPException(500, "Could not encode current camera frame.")
    return Response(
        content=encoded.tobytes(),
        media_type="image/jpeg",
        headers={"Cache-Control": "no-store, max-age=0"},
    )
