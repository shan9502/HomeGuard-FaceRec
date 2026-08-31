// components/IdentityPanel.tsx — Shows recognized identity info

import { motion, AnimatePresence } from 'framer-motion';
import { StatusBadge } from './StatusBadge';
import type { FaceResult, RecognitionStatus } from '../types';

interface IdentityPanelProps {
  faces: FaceResult[];
  globalStatus: RecognitionStatus;
  pipelineDetail: string;
  frameInFlight: boolean;
  roundTripMs: number | null;
}

// Show the "primary" face — MATCHED > UNKNOWN > first detected
function getPrimaryFace(faces: FaceResult[]): FaceResult | null {
  if (!faces.length) return null;
  const matched = faces.find((f) => f.status === 'POTENTIAL_MATCH');
  if (matched) return matched;
  const unknown = faces.find((f) => f.status === 'UNKNOWN');
  if (unknown) return unknown;
  return faces[0];
}

function GlitchText({ text, className }: { text: string; className?: string }) {
  return (
    <motion.span
      className={`glitch-text ${className ?? ''}`}
      key={text}
      initial={{ opacity: 0, x: -8 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 8 }}
      transition={{ duration: 0.2 }}
    >
      {text}
    </motion.span>
  );
}

function SimilarityBar({ value }: { value: number }) {
  const pct = Math.max(0, Math.min(1, value));
  const color = pct >= 0.45 ? '#10b981' : pct >= 0.3 ? '#f59e0b' : '#ef4444';
  return (
    <div className="sim-bar-container">
      <motion.div
        className="sim-bar-fill"
        style={{ backgroundColor: color }}
        initial={{ width: 0 }}
        animate={{ width: `${pct * 100}%` }}
        transition={{ duration: 0.4, ease: 'easeOut' }}
      />
    </div>
  );
}

export function IdentityPanel({ faces, globalStatus, pipelineDetail, frameInFlight, roundTripMs }: IdentityPanelProps) {
  const primary = getPrimaryFace(faces);

  return (
    <div className="panel identity-panel">
      <div className="panel-header">
        <span className="panel-title">BIOMETRIC ANALYSIS</span>
        <div className="panel-header-line" />
      </div>

      <div className="panel-section">
        <span className="panel-label">STATUS</span>
        <StatusBadge status={globalStatus} />
        <span className={`pipeline-status ${frameInFlight ? 'pipeline-status--busy' : ''}`}>
          <span className="pipeline-status__dot" />
          {pipelineDetail}
        </span>
      </div>

      <div className="panel-divider" />

      <div className="panel-section">
        <span className="panel-label">SUBJECT</span>
        <AnimatePresence mode="wait">
          <GlitchText
            key={primary?.identity ?? 'none'}
            text={primary?.identity?.toUpperCase() ?? '—'}
            className="identity-name"
          />
        </AnimatePresence>
      </div>

      <div className="panel-section">
        <span className="panel-label">SIMILARITY</span>
        <AnimatePresence mode="wait">
          <motion.span
            key={primary?.similarity ?? 0}
            className="similarity-value"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.2 }}
          >
            {primary && primary.similarity > 0
              ? primary.similarity.toFixed(3)
              : '0.000'}
          </motion.span>
        </AnimatePresence>
        <SimilarityBar value={primary?.similarity ?? 0} />
      </div>

      <div className="panel-section">
        <span className="panel-label">FACES DETECTED</span>
        <span className="panel-value">{faces.length}{roundTripMs ? <small className="analysis-latency"> · {roundTripMs} ms</small> : null}</span>
      </div>

      {faces.length > 1 && (
        <div className="panel-section">
          <span className="panel-label">ALL SUBJECTS</span>
          <div className="multi-face-list">
            {faces.map((f, i) => (
              <div key={i} className="multi-face-item">
                <span className={`multi-face-dot ${f.status === 'POTENTIAL_MATCH' ? 'matched' : 'unknown'}`} />
                <span className="mono">
                  {f.identity?.toUpperCase() ?? 'UNKNOWN'} · {f.similarity.toFixed(3)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
