// components/FaceOverlay.tsx — SVG bounding box + corner bracket overlays

import { motion, AnimatePresence } from 'framer-motion';
import type { FaceResult } from '../types';

interface FaceOverlayProps {
  faces: FaceResult[];
  videoWidth: number;
  videoHeight: number;
  containerWidth: number;
  containerHeight: number;
}

function CornerBrackets({
  x, y, w, h, color,
}: {
  x: number; y: number; w: number; h: number; color: string;
}) {
  const len = Math.min(w, h) * 0.2;
  const t = 2;
  return (
    <g stroke={color} strokeWidth={t} fill="none">
      {/* TL */}
      <line x1={x} y1={y + len} x2={x} y2={y} />
      <line x1={x} y1={y} x2={x + len} y2={y} />
      {/* TR */}
      <line x1={x + w - len} y1={y} x2={x + w} y2={y} />
      <line x1={x + w} y1={y} x2={x + w} y2={y + len} />
      {/* BR */}
      <line x1={x + w} y1={y + h - len} x2={x + w} y2={y + h} />
      <line x1={x + w} y1={y + h} x2={x + w - len} y2={y + h} />
      {/* BL */}
      <line x1={x + len} y1={y + h} x2={x} y2={y + h} />
      <line x1={x} y1={y + h} x2={x} y2={y + h - len} />
    </g>
  );
}

function Reticle({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  return (
    <g>
      <motion.circle
        cx={cx} cy={cy} r={r}
        stroke="#00e5ff" strokeWidth={1.5} fill="none" opacity={0.6}
        animate={{ r: [r, r * 1.25, r], opacity: [0.6, 0.2, 0.6] }}
        transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
      />
      <circle cx={cx} cy={cy} r={3} fill="#00e5ff" opacity={0.9} />
      <line x1={cx - r * 1.6} y1={cy} x2={cx - r * 0.5} y2={cy} stroke="#00e5ff" strokeWidth={1} opacity={0.5} />
      <line x1={cx + r * 0.5} y1={cy} x2={cx + r * 1.6} y2={cy} stroke="#00e5ff" strokeWidth={1} opacity={0.5} />
      <line x1={cx} y1={cy - r * 1.6} x2={cx} y2={cy - r * 0.5} stroke="#00e5ff" strokeWidth={1} opacity={0.5} />
      <line x1={cx} y1={cy + r * 0.5} x2={cx} y2={cy + r * 1.6} stroke="#00e5ff" strokeWidth={1} opacity={0.5} />
    </g>
  );
}

const STATUS_COLORS: Record<string, string> = {
  MATCHED: '#10b981',
  UNKNOWN: '#ef4444',
  ANALYZING: '#a78bfa',
  FACE_DETECTED: '#f59e0b',
  default: '#00e5ff',
};

export function FaceOverlay({
  faces,
  videoWidth,
  videoHeight,
  containerWidth,
  containerHeight,
}: FaceOverlayProps) {
  if (!videoWidth || !videoHeight) return null;

  const scale = Math.max(containerWidth / videoWidth, containerHeight / videoHeight);
  const renderedWidth = videoWidth * scale;
  const renderedHeight = videoHeight * scale;
  const offsetX = (containerWidth - renderedWidth) / 2;
  const offsetY = (containerHeight - renderedHeight) / 2;

  return (
    <svg
      className="face-overlay"
      width={containerWidth}
      height={containerHeight}
      viewBox={`0 0 ${containerWidth} ${containerHeight}`}
    >
      <AnimatePresence>
        {faces.map((face, idx) => {
          const [fx, fy, fw, fh] = face.bbox;
          
          const w = fw * scale;
          const h = fh * scale;
          const y = (fy * scale) + offsetY;
          
          // Video is mirrored via CSS scaleX(-1) and centered via object-fit cover
          const x = (renderedWidth - (fx * scale) - w) + offsetX;
          const cx = x + w / 2;
          const cy = y + h / 2;
          const color = STATUS_COLORS[face.status] ?? STATUS_COLORS.default;

          const label = face.identity
            ? face.identity.toUpperCase()
            : face.status === 'UNKNOWN'
            ? 'UNKNOWN'
            : '';
          const simLabel = face.similarity > 0
            ? `${(face.similarity * 100).toFixed(1)}%`
            : '';

          return (
            <motion.g
              key={`face-${idx}`}
              initial={{ opacity: 0, x, y }}
              animate={{ opacity: 1, x, y }}
              exit={{ opacity: 0 }}
              transition={{ 
                opacity: { duration: 0.15 },
                x: { type: "spring", stiffness: 50, damping: 15, mass: 1 },
                y: { type: "spring", stiffness: 50, damping: 15, mass: 1 }
              }}
            >
              {/* Semi-transparent fill */}
              <rect
                x={0} y={0} width={w} height={h}
                fill={color} fillOpacity={0.05}
                stroke="none"
              />

              {/* Corner brackets */}
              <CornerBrackets x={0} y={0} w={w} h={h} color={color} />

              {/* Reticle at center */}
              <Reticle cx={w / 2} cy={h / 2} r={Math.min(w, h) * 0.15} />

              {/* Identity label */}
              {label && (
                <g>
                  <rect
                    x={0} y={-26} width={Math.max(label.length * 9 + 12, 80)} height={24}
                    fill="#050a0e" fillOpacity={0.85}
                  />
                  <text
                    x={6} y={-8}
                    fill={color}
                    fontSize={11}
                    fontFamily="'Share Tech Mono', monospace"
                    letterSpacing={1.5}
                  >
                    {label}
                  </text>
                  {simLabel && (
                    <text
                      x={6 + Math.max(label.length * 9 + 12, 80) + 4}
                      y={-8}
                      fill={color}
                      fontSize={10}
                      fontFamily="'Share Tech Mono', monospace"
                      opacity={0.7}
                    >
                      {simLabel}
                    </text>
                  )}
                </g>
              )}

              {/* Detection score bar at bottom */}
              <rect
                x={0} y={h + 2}
                width={w * face.detection_score}
                height={2}
                fill={color}
                fillOpacity={0.6}
              />
            </motion.g>
          );
        })}
      </AnimatePresence>
    </svg>
  );
}
