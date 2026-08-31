// components/TelemetryPanel.tsx — Real-time performance metrics

import { motion } from 'framer-motion';

interface TelemetryPanelProps {
  fps: number;
  detectionMs: number;
  recognitionMs: number;
  faissMs: number;
  wsState: string;
  frameIndex: number;
}

function MetricBar({ value, max, color }: { value: number; max: number; color: string }) {
  const pct = Math.min(1, value / max);
  return (
    <div className="metric-bar-bg">
      <motion.div
        className="metric-bar-fill"
        style={{ backgroundColor: color, width: `${pct * 100}%` }}
        transition={{ duration: 0.3, ease: 'easeOut' }}
      />
    </div>
  );
}

function Metric({
  label,
  value,
  unit,
  max,
  color,
  good,
}: {
  label: string;
  value: number;
  unit: string;
  max: number;
  color: string;
  good: boolean;
}) {
  return (
    <div className="telemetry-metric">
      <div className="telemetry-metric-header">
        <span className="panel-label">{label}</span>
        <motion.span
          className="telemetry-value"
          style={{ color: good ? '#10b981' : '#f59e0b' }}
          key={value}
          initial={{ opacity: 0.6 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.15 }}
        >
          {value > 0 ? `${value}` : '—'}
          {value > 0 && <span className="telemetry-unit">{unit}</span>}
        </motion.span>
      </div>
      {value > 0 && <MetricBar value={value} max={max} color={color} />}
    </div>
  );
}

export function TelemetryPanel({
  fps,
  detectionMs,
  recognitionMs,
  faissMs,
  wsState,
  frameIndex,
}: TelemetryPanelProps) {
  const wsConnected = wsState === 'open';

  return (
    <div className="panel telemetry-panel">
      <div className="panel-header">
        <span className="panel-title">TELEMETRY</span>
        <div className="panel-header-line" />
      </div>

      {/* WebSocket status */}
      <div className="panel-section">
        <span className="panel-label">LINK</span>
        <span
          className="panel-value mono"
          style={{ color: wsConnected ? '#10b981' : '#ef4444' }}
        >
          {wsConnected ? 'CONNECTED' : wsState.toUpperCase()}
        </span>
      </div>

      <div className="panel-divider" />

      <Metric
        label="FPS"
        value={fps}
        unit=""
        max={60}
        color="#00e5ff"
        good={fps >= 20}
      />
      <Metric
        label="DETECTION"
        value={detectionMs}
        unit=" ms"
        max={200}
        color="#a78bfa"
        good={detectionMs < 80}
      />
      <Metric
        label="RECOGNITION"
        value={recognitionMs}
        unit=" ms"
        max={500}
        color="#f59e0b"
        good={recognitionMs < 150}
      />
      <Metric
        label="FAISS"
        value={Math.round(faissMs * 10) / 10}
        unit=" ms"
        max={5}
        color="#10b981"
        good={faissMs < 2}
      />

      <div className="panel-divider" />

      <div className="panel-section">
        <span className="panel-label">FRAMES</span>
        <span className="panel-value mono">{frameIndex.toLocaleString()}</span>
      </div>
    </div>
  );
}
