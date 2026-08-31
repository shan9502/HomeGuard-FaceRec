# HomeGuard-FaceRec / Nano Face Recognition System

A lightweight, open-source face recognition system perfect for home security, small shops, or DIY hobbyists. It turns any webcam or RTSP IP camera feed into a smart sentry that automatically detects faces, matches them against a local watchlist, and records highly efficient evidence video clips.

## Features

- ⚡ **Real-Time Offline Recognition**: Uses state-of-the-art AI (InsightFace / ArcFace) running 100% locally. No cloud subscriptions, complete privacy.
- 🚀 **GPU Accelerated**: Automatically utilizes NVIDIA GPUs (via ONNX Runtime CUDA) for blazing-fast inference speeds.
- 🎯 **Watchlist Matching**: Easily add subjects to a watchlist. The system will track and alert when a known individual is detected.
- 📹 **Automated Evidence Capture**: Automatically records high-efficiency, portable 10-second H.264 `.mp4` video clips (5 seconds before the event, 5 seconds after) whenever a watchlist match occurs.
- 🖥️ **Modern Sentry HUD**: A sleek, dark-mode React frontend interface for monitoring cameras, managing watchlists, and reviewing evidence events.
- 🔌 **Multiple Video Sources**: Supports USB webcams (e.g., `0`), RTSP network streams, or local video files.

## Prerequisites

- **Python 3.10+** (For the backend AI engine)
- **Node.js** (For the frontend UI)
- *(Highly Recommended)* **NVIDIA GPU**: A dedicated NVIDIA GPU (like an RTX 3060) with the **CUDA Toolkit (12.x)** installed for hardware acceleration. Without it, the system will fall back to CPU processing, which is significantly slower.

## Installation & Setup

1. **Clone the repository**
   ```bash
   git clone https://github.com/yourusername/HomeGuard-FaceRec.git
   cd HomeGuard-FaceRec
   ```

2. **One-Click Start (Windows)**
   If you are on Windows, you can simply run the provided batch file. It will automatically set up the Python virtual environment, install backend dependencies, install frontend dependencies, and launch both servers.
   ```cmd
   start.bat
   ```

3. **Manual Setup**
   *Backend:*
   ```bash
   cd backend
   python -m venv env
   source env/bin/activate  # On Windows use: env\Scripts\activate
   pip install -r requirements.txt
   uvicorn app.main:app --host 0.0.0.0 --port 8000
   ```
   *Frontend:*
   ```bash
   cd frontend
   npm install
   npm run dev
   ```

## Usage

1. Open your browser and navigate to `http://localhost:5173` (or the port Vite provides).
2. Use the **Watchlist** panel on the left to register a new subject using your webcam.
3. Use the **Camera Settings** (center panel) to connect to your preferred camera stream.
4. When a registered subject walks in front of the camera, an event will trigger and appear in the right-hand **Live Events** sidebar.
5. Click on any event to view the captured timestamps, still frames, and the 10-second evidence video clip.

## Technology Stack

- **Backend**: FastAPI, Python, InsightFace, ONNX Runtime (GPU), FAISS, OpenCV, imageio-ffmpeg
- **Frontend**: React, TypeScript, Vite, Framer Motion

## License
This project is open-source and available under the [MIT License](LICENSE).
