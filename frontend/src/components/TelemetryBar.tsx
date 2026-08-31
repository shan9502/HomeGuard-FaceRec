// components/TelemetryBar.tsx — Bottom status bar with telemetry

import { motion } from 'framer-motion';
import type { ChannelStatus, WSState } from '../types';

interface TelemetryBarProps {
  fps: number;
  detectionMs: number;
  recognitionMs: number;
  faissMs: number;
  wsState: WSState;
  modelName: string;
  frameIndex: number;
  channels: ChannelStatus[];
  eventCount: number;
  unreviewed: number;
}

function Chip({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="telem-chip">
      <span className="telem-chip-label">{label}</span>
      <span className="telem-chip-value mono" style={color ? { color } : {}}>
        {value}
      </span>
    </div>
  );
}

export function TelemetryBar({
  fps, detectionMs, recognitionMs, faissMs,
  wsState, modelName, frameIndex,
  channels, eventCount, unreviewed,
}: TelemetryBarProps) {
  const wsColor = wsState === 'open' ? '#10b981' : wsState === 'connecting' ? '#f59e0b' : '#ef4444';

  return (
    <footer className="telemetry-bar">
      <div className="telem-group">
        <Chip label="LINK" value={wsState.toUpperCase()} color={wsColor} />
        <Chip label="FPS" value={fps > 0 ? `${fps}` : '—'} color={fps >= 20 ? '#10b981' : '#f59e0b'} />
        <Chip label="DETECT" value={detectionMs > 0 ? `${detectionMs}ms` : '—'} />
        <Chip label="RECOG" value={recognitionMs > 0 ? `${recognitionMs}ms` : '—'} />
        <Chip label="FAISS" value={faissMs > 0 ? `${faissMs.toFixed(1)}ms` : '—'} />
      </div>

      <div className="telem-divider" />

      <div className="telem-group">
        <Chip label="MODEL" value={modelName.toUpperCase() || '—'} color="#a78bfa" />
        <Chip label="FRAMES" value={frameIndex.toLocaleString()} />
      </div>

      <div className="telem-divider" />

      <div className="telem-group">
        {channels.map((ch) => (
          <div key={ch.channel_id} className="telem-channel">
            <span
              className="telem-channel-dot"
              style={{ backgroundColor: ch.running ? '#10b981' : '#ef4444' }}
            />
            <span className="mono">{ch.channel_id}</span>
            {ch.running && <span className="mono" style={{ opacity: 0.6 }}>{ch.fps}fps</span>}
          </div>
        ))}
      </div>

      <div className="telem-divider" />

      <div className="telem-group">
        <Chip label="EVENTS" value={`${eventCount}`} />
        {unreviewed > 0 && (
          <motion.div
            className="telem-alert-badge"
            animate={{ opacity: [1, 0.5, 1] }}
            transition={{ duration: 1.5, repeat: Infinity }}
          >
            {unreviewed} UNREVIEWED
          </motion.div>
        )}
      </div>

      <div className="telem-right">
        <span className="mono" style={{ opacity: 0.4, fontSize: 10 }}>
          LOCAL · OFFLINE · NO CLOUD
        </span>
      </div>
    </footer>
  );
}
