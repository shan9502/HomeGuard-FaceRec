// components/CameraViewport.tsx — Camera feed + HUD overlays

import { useRef, useState, useEffect } from 'react';
import { useCamera } from '../hooks/useCamera';
import { FaceOverlay } from './FaceOverlay';
import { ScanLine } from './ScanLine';
import type { FaceResult } from '../types';

interface CameraViewportProps {
  sendFrame: (blob: Blob) => boolean;
  faces: FaceResult[];
  cameraEnabled: boolean;
  onToggleCamera: () => void;
}

export function CameraViewport({ sendFrame, faces, cameraEnabled, onToggleCamera }: CameraViewportProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState({ vw: 1280, vh: 720, cw: 0, ch: 0 });
  const [zoom, setZoom] = useState(1.0);
  const [showGrid, setShowGrid] = useState(true);
  const [mirrored, setMirrored] = useState(true);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const dragStart = useRef({ x: 0, y: 0 });

  const { cameraReady, cameraError } = useCamera({
    videoRef,
    sendFrame,
    frameInterval: 100,
    jpegQuality: 0.75,
    enabled: cameraEnabled,
  });

  // Track container + video dimensions for overlay scaling
  useEffect(() => {
    const updateDims = () => {
      if (!containerRef.current || !videoRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      setDimensions({
        vw: videoRef.current.videoWidth || 1280,
        vh: videoRef.current.videoHeight || 720,
        cw: rect.width,
        ch: rect.height,
      });
    };
    updateDims();
    const ro = new ResizeObserver(updateDims);
    if (containerRef.current) ro.observe(containerRef.current);
    videoRef.current?.addEventListener('loadedmetadata', updateDims);
    return () => {
      ro.disconnect();
      videoRef.current?.removeEventListener('loadedmetadata', updateDims);
    };
  }, [cameraReady]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement && document.fullscreenElement === containerRef.current);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen().catch(err => console.error(err));
    } else {
      document.exitFullscreen().catch(err => console.error(err));
    }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (zoom <= 1.0) return;
    setIsDragging(true);
    dragStart.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging) return;
    setPan({ x: e.clientX - dragStart.current.x, y: e.clientY - dragStart.current.y });
  };

  const handleMouseUpOrLeave = () => setIsDragging(false);

  return (
    <div 
      className={`camera-viewport ${dimensions.cw > 0 && dimensions.cw < 600 ? 'camera-viewport--small' : ''}`} 
      ref={containerRef}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUpOrLeave}
      onMouseLeave={handleMouseUpOrLeave}
      style={{ cursor: zoom > 1.0 ? (isDragging ? 'grabbing' : 'grab') : 'default' }}
    >
      {/* Corner decorations */}
      <div className="viewport-corner viewport-corner--tl" aria-hidden="true" />
      <div className="viewport-corner viewport-corner--tr" aria-hidden="true" />
      <div className="viewport-corner viewport-corner--bl" aria-hidden="true" />
      <div className="viewport-corner viewport-corner--br" aria-hidden="true" />

      {/* Zoom container */}
      <div style={{ 
        position: 'absolute', 
        inset: 0, 
        transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, 
        transformOrigin: 'center center',
        transition: isDragging ? 'none' : 'transform 0.1s ease-out',
        pointerEvents: 'none' // Let dragging happen on the root container
      }}>
        {/* Video feed */}
        <video
          ref={videoRef}
          className={`camera-video ${mirrored ? 'camera-video--mirrored' : ''}`}
          autoPlay
          muted
          playsInline
          aria-label="Camera feed"
        />

        {/* Scan line animation */}
        {cameraReady && <ScanLine />}

        {/* Face bounding box overlays */}
        {cameraReady && dimensions.cw > 0 && (
          <FaceOverlay
            faces={faces}
            videoWidth={dimensions.vw}
            videoHeight={dimensions.vh}
            containerWidth={dimensions.cw}
            containerHeight={dimensions.ch}
          />
        )}
      </div>

      {/* Error / loading states */}
      {cameraError && (
        <div className="camera-error">
          <span className="mono">⚠ CAMERA ERROR</span>
          <small>{cameraError}</small>
        </div>
      )}

      {!cameraReady && !cameraError && (
        <div className="camera-loading">
          <div className="camera-loading-spinner" />
          <span className="mono">INITIALIZING SENSOR...</span>
        </div>
      )}

      {/* Grid overlay (subtle technical grid) */}
      {showGrid && <div className="viewport-grid" aria-hidden="true" />}

      <div className="camera-toolbar camera-toolbar--left" onMouseDown={e => e.stopPropagation()}>
        <span className="camera-toolbar__label">CAM 01</span>
        <span className="camera-toolbar__meta">1280 × 720</span>
      </div>

      {/* Sensor controls */}
      <div className="camera-toolbar camera-toolbar--right" onMouseDown={e => e.stopPropagation()}>
        {cameraReady && (
          <div className="live-indicator live-indicator--static">
            <span className="live-dot" />
            <span className="mono">LIVE</span>
          </div>
        )}
        <button
          onClick={onToggleCamera}
          className={`camera-control camera-control--sensor ${cameraEnabled ? 'camera-control--active' : 'camera-control--danger'}`}
          aria-pressed={cameraEnabled}
        >
          {cameraEnabled ? 'PAUSE SENSOR' : 'START SENSOR'}
        </button>
      </div>

      {/* View controls */}
      <div className="view-controls" onMouseDown={e => e.stopPropagation()}>
        <button className={`view-control ${isFullscreen ? 'view-control--selected' : ''}`} onClick={toggleFullscreen} title="Toggle fullscreen view">FULL</button>
        <button className={`view-control ${showGrid ? 'view-control--selected' : ''}`} onClick={() => setShowGrid((value) => !value)} aria-pressed={showGrid} title="Toggle guide grid">GRID</button>
        <button className={`view-control ${mirrored ? 'view-control--selected' : ''}`} onClick={() => setMirrored((value) => !value)} aria-pressed={mirrored} title="Toggle mirrored preview">MIRROR</button>
        <span className="view-control__divider" />
        <span className="zoom-label">ZOOM</span>
        <button 
          className="zoom-button" 
          onClick={() => {
            const levels = [0.2, 0.5, 1.0, 1.5, 2.0, 3.0];
            setZoom(prev => {
              const idx = levels.indexOf(prev);
              const nextZoom = levels[idx === -1 || idx === levels.length - 1 ? 0 : idx + 1];
              if (nextZoom <= 1.0) setPan({ x: 0, y: 0 });
              return nextZoom;
            });
          }}
          aria-label="Cycle camera zoom"
        >
          {zoom.toFixed(1)}×
        </button>
      </div>
    </div>
  );
}
