// components/StatusBadge.tsx — Animated status pill

import { motion, AnimatePresence } from 'framer-motion';
import type { RecognitionStatus } from '../types';

interface StatusBadgeProps {
  status: RecognitionStatus;
}

const STATUS_CONFIG: Record<
  RecognitionStatus,
  { label: string; color: string; pulse: boolean }
> = {
  IDLE:            { label: 'IDLE',            color: '#4b5563', pulse: false },
  SCANNING:        { label: 'SCANNING',        color: '#00e5ff', pulse: true  },
  FACE_DETECTED:   { label: 'FACE DETECTED',   color: '#f59e0b', pulse: true  },
  ANALYZING:       { label: 'ANALYZING',       color: '#a78bfa', pulse: true  },
  POTENTIAL_MATCH: { label: 'POTENTIAL MATCH', color: '#10b981', pulse: false },
  UNKNOWN:         { label: 'UNKNOWN',         color: '#ef4444', pulse: false },
  NO_FACE:         { label: 'NO SIGNAL',       color: '#4b5563', pulse: false },
};

export function StatusBadge({ status }: StatusBadgeProps) {
  const cfg = STATUS_CONFIG[status] ?? STATUS_CONFIG.IDLE;

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={status}
        initial={{ opacity: 0, scale: 0.9, y: -4 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.9, y: 4 }}
        transition={{ duration: 0.2 }}
        className="status-badge"
        style={{ '--status-color': cfg.color } as React.CSSProperties}
      >
        <span className={`status-dot ${cfg.pulse ? 'status-dot--pulse' : ''}`} />
        <span className="status-label">{cfg.label}</span>
      </motion.div>
    </AnimatePresence>
  );
}
