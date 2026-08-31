// components/RegisterModal.tsx — Guided face registration UI

import { useState, useRef, useCallback, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

const API = 'http://localhost:8000';
const REQUIRED_SAMPLES = 10;
const CAPTURE_INTERVAL_MS = 400;

interface RegisterModalProps {
  onClose: () => void;
  onSuccess: () => void;
}

type Step = 'NAME' | 'CAPTURING' | 'UPLOADING' | 'SUCCESS' | 'ERROR';

export function RegisterModal({ onClose, onSuccess }: RegisterModalProps) {
  const [step, setStep] = useState<Step>('NAME');
  const [name, setName] = useState('');
  const [capturedBlobs, setCapturedBlobs] = useState<Blob[]>([]);
  const [error, setError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const captureIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const capturedRef = useRef<Blob[]>([]);

  const stopStream = useCallback(() => {
    if (captureIntervalRef.current) clearInterval(captureIntervalRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  useEffect(() => {
    return () => stopStream();
  }, [stopStream]);

  async function startCapture() {
    setError(null);
    capturedRef.current = [];
    setCapturedBlobs([]);
    setStep('CAPTURING');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      // Start capturing frames
      captureIntervalRef.current = setInterval(() => {
        if (capturedRef.current.length >= REQUIRED_SAMPLES) {
          clearInterval(captureIntervalRef.current!);
          handleUpload(capturedRef.current);
          return;
        }

        if (!canvasRef.current) {
          canvasRef.current = document.createElement('canvas');
        }
        const canvas = canvasRef.current;
        const video = videoRef.current;
        if (!video) return;

        canvas.width = video.videoWidth || 640;
        canvas.height = video.videoHeight || 480;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(video, 0, 0);

        canvas.toBlob(
          (blob) => {
            if (!blob) return;
            capturedRef.current = [...capturedRef.current, blob];
            setCapturedBlobs([...capturedRef.current]);
          },
          'image/jpeg',
          0.9
        );
      }, CAPTURE_INTERVAL_MS);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Camera error');
      setStep('ERROR');
    }
  }

  async function handleUpload(blobs: Blob[]) {
    stopStream();
    setStep('UPLOADING');

    try {
      const formData = new FormData();
      formData.append('name', name.trim());
      blobs.forEach((blob, i) => {
        formData.append('frames', blob, `frame_${i}.jpg`);
      });

      const res = await fetch(`${API}/register`, {
        method: 'POST',
        body: formData,
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail ?? `Server error ${res.status}`);
      }

      setStep('SUCCESS');
      setTimeout(() => {
        onSuccess();
        onClose();
      }, 1500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
      setStep('ERROR');
    }
  }

  const progress = Math.min(capturedBlobs.length / REQUIRED_SAMPLES, 1);

  return (
    <AnimatePresence>
      <motion.div
        className="modal-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={(e) => e.target === e.currentTarget && onClose()}
      >
        <motion.div
          className="modal-box"
          initial={{ scale: 0.9, opacity: 0, y: 20 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.9, opacity: 0, y: 20 }}
          transition={{ type: 'spring', stiffness: 300, damping: 25 }}
        >
          <div className="modal-header">
            <span className="panel-title">REGISTER IDENTITY</span>
            <button className="modal-close" onClick={onClose} id="btn-close-register">✕</button>
          </div>

          {/* NAME step */}
          {step === 'NAME' && (
            <div className="modal-step">
              <label className="panel-label" htmlFor="register-name">SUBJECT NAME</label>
              <input
                id="register-name"
                className="hud-input"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter name..."
                autoFocus
                onKeyDown={(e) => e.key === 'Enter' && name.trim() && startCapture()}
              />
              <button
                id="btn-start-capture"
                className="hud-btn hud-btn--primary"
                onClick={startCapture}
                disabled={!name.trim()}
              >
                BEGIN CAPTURE
              </button>
            </div>
          )}

          {/* CAPTURING step */}
          {step === 'CAPTURING' && (
            <div className="modal-step">
              <div className="register-preview">
                <video ref={videoRef} className="register-video" autoPlay muted playsInline />
                <div className="register-overlay-text mono">
                  FACE THE CAMERA — HOLD STILL
                </div>
              </div>

              <div className="capture-progress-section">
                <div className="capture-progress-header">
                  <span className="panel-label">CAPTURING SAMPLES</span>
                  <span className="panel-value mono">
                    {capturedBlobs.length} / {REQUIRED_SAMPLES}
                  </span>
                </div>
                <div className="capture-progress-bar">
                  <motion.div
                    className="capture-progress-fill"
                    animate={{ width: `${progress * 100}%` }}
                    transition={{ duration: 0.3 }}
                  />
                </div>
                <div className="capture-dots">
                  {Array.from({ length: REQUIRED_SAMPLES }).map((_, i) => (
                    <div
                      key={i}
                      className={`capture-dot ${i < capturedBlobs.length ? 'capture-dot--filled' : ''}`}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* UPLOADING step */}
          {step === 'UPLOADING' && (
            <div className="modal-step modal-step--center">
              <div className="uploading-spinner" />
              <span className="mono">GENERATING IDENTITY VECTOR...</span>
              <small className="mono" style={{ opacity: 0.5 }}>
                Averaging {capturedBlobs.length} samples
              </small>
            </div>
          )}

          {/* SUCCESS step */}
          {step === 'SUCCESS' && (
            <div className="modal-step modal-step--center">
              <motion.div
                className="success-icon"
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 400, damping: 20 }}
              >
                ✓
              </motion.div>
              <span className="mono" style={{ color: '#10b981' }}>
                REGISTRATION SUCCESSFUL
              </span>
              <span className="mono" style={{ opacity: 0.6, fontSize: 13 }}>
                {name.toUpperCase()} ADDED TO DATABASE
              </span>
            </div>
          )}

          {/* ERROR step */}
          {step === 'ERROR' && (
            <div className="modal-step modal-step--center">
              <span className="mono" style={{ color: '#ef4444' }}>⚠ ERROR</span>
              <span className="mono" style={{ opacity: 0.7, fontSize: 13 }}>{error}</span>
              <button
                id="btn-retry-register"
                className="hud-btn"
                onClick={() => setStep('NAME')}
              >
                RETRY
              </button>
            </div>
          )}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
