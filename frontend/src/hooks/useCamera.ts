// hooks/useCamera.ts — Webcam capture + frame sending to WebSocket

import { useCallback, useEffect, useRef, useState } from 'react';

interface UseCameraOptions {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  sendFrame: (blob: Blob) => boolean;
  frameInterval?: number; // ms between sent frames
  jpegQuality?: number;   // 0.0–1.0
  enabled?: boolean;
}

export function useCamera({
  videoRef,
  sendFrame,
  frameInterval = 300,  // ~3 fps sent to backend (CPU inference takes ~200–500ms/frame)
  jpegQuality = 0.75,
  enabled = true,
}: UseCameraOptions) {
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const mountedRef = useRef(true);
  const sendingRef = useRef(false);  // backpressure guard

  const stopCapture = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const startFrameSending = useCallback(() => {
    stopCapture();
    if (!enabled) return;

    // Lazily create canvas
    if (!canvasRef.current) {
      canvasRef.current = document.createElement('canvas');
    }
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    intervalRef.current = setInterval(() => {
      const video = videoRef.current;
      if (!video || video.readyState < 2) return;
      // Skip if previous frame hasn't been handed off yet (backpressure)
      if (sendingRef.current) return;

      sendingRef.current = true;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      ctx.drawImage(video, 0, 0);

      canvas.toBlob(
        (blob) => {
          sendingRef.current = false;
          if (blob) sendFrame(blob);
        },
        'image/jpeg',
        jpegQuality
      );
    }, frameInterval);

  }, [enabled, frameInterval, jpegQuality, sendFrame, stopCapture, videoRef]);

  const startCamera = useCallback(async () => {
    if (!enabled) return;
    setCameraError(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: false,
      });

      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.onloadedmetadata = () => {
          videoRef.current?.play();
          if (mountedRef.current) {
            setCameraReady(true);
            startFrameSending();
          }
        };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Camera access denied';
      setCameraError(msg);
      setCameraReady(false);
    }
  }, [enabled, videoRef, startFrameSending]);

  const stopCamera = useCallback(() => {
    stopCapture();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, [stopCapture, videoRef]);

  useEffect(() => {
    mountedRef.current = true;
    startCamera();

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        stopCamera();
      } else {
        startCamera();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      mountedRef.current = false;
      document.removeEventListener('visibilitychange', handleVisibility);
      stopCamera();
    };
  }, [startCamera, stopCamera]);

  return { cameraReady, cameraError, stopCamera, startCamera };
}
