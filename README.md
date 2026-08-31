# HomeGuard-FaceRec / [Nano] Face Recognition System

A lightweight, open-source face recognition system perfect for home security, small shops, or DIY hobbyists. It turns any webcam or RTSP IP camera feed into a smart sentry that automatically detects faces, matches them against a local watchlist, and records highly efficient evidence video clips.

![HomeGuard-FaceRec Interface](docs/ui_sample.png)

## Features

- ⚡ **Real-Time Offline Recognition**: Uses InsightFace/ArcFace-compatible models for local face detection and recognition. Processing can run entirely on your own machine without requiring a cloud recognition service.
- 🚀 **GPU Accelerated**: Supports NVIDIA GPU acceleration through ONNX Runtime CUDA for faster inference, with CPU fallback.
- 🎯 **Watchlist Matching**: Easily add subjects to a watchlist. The system will track and alert when a known individual is detected.
- 📹 **Automated Evidence Capture**: Automatically records high-efficiency, portable 10-second H.264 `.mp4` video clips (5 seconds before the event, 5 seconds after) whenever a watchlist match occurs.
- 🖥️ **Modern Sentry HUD**: A sleek, dark-mode React frontend interface for monitoring cameras, managing watchlists, and reviewing evidence events.
- 🔌 **Multiple Video Sources**: Supports USB webcams (e.g., `0`), RTSP network streams, or local video files.

⚠️ **Hobby Project:**

> HomeGuard-FaceRec is intended for experimentation and lightweight, authorized security use. It is not a certified professional security or biometric identification system.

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
3. **Manual Setup (Cross-Platform: Linux / macOS / Windows)**

   *Disclaimer: The manual setup should work across all major operating systems, but this project has currently only been tested on Windows.*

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

## Privacy & Responsible Use

HomeGuard-FaceRec is a hobby project intended for authorized, consent-based
home, shop, and personal security applications.

The system processes biometric data and recorded video locally. Users are
responsible for complying with applicable privacy, biometric-data,
surveillance, and video-recording laws in their jurisdiction.

Do not use the system to identify, monitor, or record individuals without
appropriate authorization.

## License

The HomeGuard-FaceRec source code is released under the [MIT License](LICENSE).

This project uses third-party libraries and pretrained AI models that are
subject to their own licenses and terms. In particular, InsightFace and its
pretrained model weights may have usage restrictions separate from the
project's source code.

Model weights are not included in this repository. Users are responsible for
obtaining and using third-party models in accordance with their respective
licenses.
