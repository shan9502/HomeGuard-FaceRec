"""
benchmark.py — Profile buffalo_l vs buffalo_s on your hardware.

Run this ONCE before building the application to understand which model
suits your machine.

Usage:
    cd backend
    python benchmark.py

What it measures:
  - Model load time
  - First inference time (cold)
  - Average inference time (warm, N=20 frames)
  - FPS estimate
  - CPU + Memory usage
  - Detection quality on webcam frames

Results are printed as a side-by-side comparison table.

IMPORTANT:
  Do NOT skip this. The threshold and recognition_every_n_frames settings
  in config.py should be tuned based on these results.
"""

from __future__ import annotations

import gc
import os
import sys
import time
from pathlib import Path

# ── Ensure backend/ is on sys.path when run from project root ──────────────
HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))

import cv2
import numpy as np
import psutil

os.environ["INSIGHTFACE_ROOT"] = str(HERE / "models")


def measure_memory_mb() -> float:
    process = psutil.Process(os.getpid())
    return process.memory_info().rss / (1024 * 1024)


def benchmark_model(
    model_name: str,
    frames: list[np.ndarray],
    n_warmup: int = 3,
    n_measure: int = 20,
) -> dict:
    """Benchmark a single InsightFace model pack."""
    print(f"\n  Loading {model_name}...")

    from insightface.app import FaceAnalysis

    mem_before = measure_memory_mb()
    t_load_start = time.perf_counter()
    app = FaceAnalysis(
        name=model_name,
        root=str(HERE / "models"),
        providers=["CUDAExecutionProvider", "CPUExecutionProvider"],
    )
    app.prepare(ctx_id=0, det_size=(640, 640))
    load_time_ms = (time.perf_counter() - t_load_start) * 1000
    mem_after_load = measure_memory_mb()

    print(f"  {model_name} loaded in {load_time_ms:.0f} ms")

    # ── Warmup ─────────────────────────────────────────────────────────────
    print(f"  Warming up ({n_warmup} frames)...")
    for frame in frames[:n_warmup]:
        _ = app.get(frame)

    # ── Measure inference ──────────────────────────────────────────────────
    print(f"  Measuring inference ({n_measure} frames)...")
    inference_times: list[float] = []
    face_counts: list[int] = []

    for frame in (frames * (n_measure // len(frames) + 1))[:n_measure]:
        t0 = time.perf_counter()
        faces = app.get(frame)
        dt = (time.perf_counter() - t0) * 1000
        inference_times.append(dt)
        face_counts.append(len(faces))

    # First inference (from warmup — index 0 of frames)
    t_first_start = time.perf_counter()
    _ = app.get(frames[0])
    first_inference_ms = (time.perf_counter() - t_first_start) * 1000

    avg_ms = float(np.mean(inference_times))
    min_ms = float(np.min(inference_times))
    max_ms = float(np.max(inference_times))
    fps = 1000.0 / avg_ms if avg_ms > 0 else 0.0
    avg_faces = float(np.mean(face_counts))
    mem_used = mem_after_load - mem_before

    result = {
        "model": model_name,
        "load_time_ms": round(load_time_ms, 1),
        "first_inference_ms": round(first_inference_ms, 1),
        "avg_inference_ms": round(avg_ms, 1),
        "min_inference_ms": round(min_ms, 1),
        "max_inference_ms": round(max_ms, 1),
        "fps_estimate": round(fps, 1),
        "avg_faces_detected": round(avg_faces, 1),
        "memory_mb": round(mem_used, 1),
    }

    # Cleanup
    del app
    gc.collect()

    return result


def capture_benchmark_frames(n: int = 10) -> list[np.ndarray]:
    """Capture N frames from webcam for benchmarking."""
    print(f"\n  Opening webcam to capture {n} benchmark frames...")
    cap = cv2.VideoCapture(0, cv2.CAP_DSHOW)
    if not cap.isOpened():
        cap = cv2.VideoCapture(0)
    if not cap.isOpened():
        print("  ⚠  Cannot open webcam. Using synthetic frames.")
        return [np.random.randint(0, 255, (720, 1280, 3), dtype=np.uint8) for _ in range(n)]

    cap.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 720)

    frames = []
    # Discard first few frames (camera warmup)
    for _ in range(5):
        cap.read()
        time.sleep(0.05)

    for i in range(n):
        ret, frame = cap.read()
        if ret and frame is not None:
            frames.append(frame)
            print(f"    Frame {i+1}/{n} captured")
        time.sleep(0.05)

    cap.release()

    if not frames:
        print("  ⚠  No frames captured. Using synthetic frames.")
        return [np.random.randint(0, 255, (720, 1280, 3), dtype=np.uint8) for _ in range(n)]

    print(f"  Captured {len(frames)} frames ({frames[0].shape[1]}x{frames[0].shape[0]})")
    return frames


def print_results(r_l: dict, r_s: dict) -> None:
    """Print side-by-side benchmark comparison."""
    sep = "─" * 58
    print(f"\n\n{'═' * 58}")
    print(f"  MODEL BENCHMARK RESULTS")
    print(f"{'═' * 58}")
    print(f"  {'Metric':<28} {'buffalo_l':>12} {'buffalo_s':>12}")
    print(f"  {sep}")

    metrics = [
        ("Load time (ms)",        "load_time_ms"),
        ("First inference (ms)",  "first_inference_ms"),
        ("Avg inference (ms)",    "avg_inference_ms"),
        ("Min inference (ms)",    "min_inference_ms"),
        ("Max inference (ms)",    "max_inference_ms"),
        ("Est. FPS",              "fps_estimate"),
        ("Avg faces detected",    "avg_faces_detected"),
        ("Memory delta (MB)",     "memory_mb"),
    ]

    for label, key in metrics:
        v_l = r_l.get(key, "N/A")
        v_s = r_s.get(key, "N/A")
        print(f"  {label:<28} {str(v_l):>12} {str(v_s):>12}")

    print(f"  {sep}")
    print(f"\n  RECOMMENDATION:")

    fps_l = r_l.get("fps_estimate", 0)
    fps_s = r_s.get("fps_estimate", 0)

    if fps_l >= 15:
        print(f"  ✓ buffalo_l runs at {fps_l} FPS → ACCURACY mode viable")
        print(f"    Use: active_model = 'buffalo_l' in config.py")
    else:
        print(f"  ⚠  buffalo_l only {fps_l} FPS → consider buffalo_s for real-time")

    if fps_s >= 25:
        print(f"  ✓ buffalo_s runs at {fps_s} FPS → SPEED mode viable")

    print(f"\n  Update config.py thresholds based on your similarity scores.")
    print(f"{'═' * 58}\n")


def main():
    print("=" * 58)
    print("  FACE RECOGNITION BENCHMARK")
    print("  buffalo_l  vs  buffalo_s")
    print("=" * 58)
    print(f"  Python: {sys.version.split()[0]}")

    try:
        import insightface
        print(f"  InsightFace: {insightface.__version__}")
    except ImportError:
        print("  ✗ InsightFace not installed!")
        print("    pip install insightface")
        sys.exit(1)

    try:
        import onnxruntime as ort
        print(f"  ONNX Runtime: {ort.__version__}")
        providers = ort.get_available_providers()
        print(f"  Providers: {providers}")
        if "CUDAExecutionProvider" in providers:
            print("  ✓ CUDA is available — GPU acceleration active")
        else:
            print("  ⚠  CUDA not available — running on CPU only")
    except ImportError:
        print("  ✗ onnxruntime not installed!")
        sys.exit(1)

    try:
        import faiss
        print(f"  FAISS: installed")
    except ImportError:
        print("  ⚠  FAISS not installed — install: pip install faiss-cpu")

    print(f"  Memory (process): {measure_memory_mb():.0f} MB")

    # Capture benchmark frames
    frames = capture_benchmark_frames(n=10)

    # Benchmark buffalo_l
    print("\n" + "─" * 58)
    print("  Benchmarking buffalo_l (ACCURACY)...")
    print("─" * 58)
    results_l = benchmark_model("buffalo_l", frames, n_warmup=2, n_measure=15)

    # Benchmark buffalo_s
    print("\n" + "─" * 58)
    print("  Benchmarking buffalo_s (SPEED)...")
    print("─" * 58)
    results_s = benchmark_model("buffalo_s", frames, n_warmup=2, n_measure=15)

    # Print comparison
    print_results(results_l, results_s)

    print("  Next steps:")
    print("  1. Update backend/app/config.py with active_model based on results")
    print("  2. Register identities: POST /register")
    print("  3. Calibrate similarity_threshold using benchmark.py --calibrate")
    print()


if __name__ == "__main__":
    main()
