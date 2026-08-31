// components/ConfigurationModal.tsx — Active model display + model selector + threshold control

import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

const API = 'http://localhost:8000';

interface ModelMeta {
  id: string;
  name: string;
  description: string;
  backbone: string;
  metric: string;
  speed: 'fast' | 'medium' | 'slow';
  recommended: boolean;
}

interface ConfigurationModalProps {
  inferenceMs: number;
  detectionMs: number;
  lastSimilarity?: number;       // raw score from last face match attempt
  onClose: () => void;
}

const SPEED_COLORS: Record<string, string> = {
  fast: '#10b981',
  medium: '#a78bfa',
  slow: '#f59e0b',
};

export function ConfigurationModal({ inferenceMs, detectionMs, lastSimilarity, onClose }: ConfigurationModalProps) {
  const [models, setModels] = useState<ModelMeta[]>([]);
  const [activeModel, setActiveModel] = useState<string>('buffalo_l');
  const [threshold, setThreshold] = useState<number>(0.30);
  const [loadTimeMs, setLoadTimeMs] = useState<number>(0);
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [thresholdDirty, setThresholdDirty] = useState(false);
  const [savingThreshold, setSavingThreshold] = useState(false);

  // Fetch model catalog + current config on mount and after switch
  const fetchConfig = useCallback(async () => {
    try {
      const [modelsRes, configRes] = await Promise.all([
        fetch(`${API}/config/models`),
        fetch(`${API}/config`),
      ]);
      if (modelsRes.ok) {
        const data = await modelsRes.json();
        setModels(data.models ?? []);
        setActiveModel(data.active ?? 'buffalo_l');
      }
      if (configRes.ok) {
        const cfg = await configRes.json();
        setActiveModel(cfg.active_model ?? 'buffalo_l');
        setThreshold(cfg.similarity_threshold ?? 0.30);
        setLoadTimeMs(cfg.load_time_ms ?? 0);
      }
    } catch { /* backend not up yet */ }
  }, []);

  useEffect(() => { fetchConfig(); }, [fetchConfig]);

  // Switch model
  async function handleSwitch(modelId: string) {
    if (switching || modelId === activeModel) return;
    setSwitching(true);
    setSwitchError(null);
    try {
      const form = new FormData();
      form.append('model_name', modelId);
      const res = await fetch(`${API}/config/model`, { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail ?? 'Switch failed');
      setActiveModel(data.active_model);
      setLoadTimeMs(data.load_time_ms ?? 0);
    } catch (err) {
      setSwitchError(err instanceof Error ? err.message : 'Error switching model');
    } finally {
      setSwitching(false);
    }
  }

  // Save threshold
  async function saveThreshold() {
    setSavingThreshold(true);
    try {
      const form = new FormData();
      form.append('threshold', String(threshold));
      await fetch(`${API}/config/threshold`, { method: 'POST', body: form });
      setThresholdDirty(false);
    } catch { /* ignore */ }
    finally { setSavingThreshold(false); }
  }

  const activeMeta = models.find(m => m.id === activeModel);
  const thresholdColor = threshold < 0.25
    ? '#ef4444'   // too low — false positives
    : threshold > 0.55
    ? '#f59e0b'   // high — may miss matches
    : '#10b981';  // good range
  const needsSpeedMode = detectionMs > 350;

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => e.target === e.currentTarget && onClose()}
      style={{ zIndex: 1000 }}
    >
      <motion.div
        className="modal-box"
        initial={{ scale: 0.93, opacity: 0, y: 20 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.93, opacity: 0, y: 20 }}
        transition={{ type: 'spring', stiffness: 280, damping: 26 }}
        style={{ maxHeight: '90vh', overflowY: 'auto' }}
      >
        <div className="modal-header">
          <div>
            <span className="panel-title">RECOGNITION ENGINE & CONFIGURATION</span>
          </div>
          <button className="modal-close" onClick={onClose} id="btn-close-config">✕</button>
        </div>
        <div className="panel-header-line" style={{ marginBottom: '10px' }} />

      {/* Active model display */}
      <AnimatePresence mode="wait">
        <motion.div
          key={activeModel}
          className="active-model-block"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
        >
          <div className="active-model-name mono">
            {activeMeta?.name ?? activeModel.toUpperCase()}
          </div>
          {activeMeta && (
            <>
              <div className="active-model-detail">
                <span className="model-badge" style={{ color: '#a78bfa' }}>
                  {activeMeta.backbone}
                </span>
                <span className="model-badge" style={{ color: '#00e5ff' }}>
                  {activeMeta.metric}
                </span>
                <span className="model-badge" style={{ color: SPEED_COLORS[activeMeta.speed] }}>
                  {activeMeta.speed.toUpperCase()}
                </span>
              </div>
              {activeMeta.recommended && (
                <span className="model-recommended-tag">★ RECOMMENDED</span>
              )}
            </>
          )}
          {loadTimeMs > 0 && (
            <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
              loaded in {Math.round(loadTimeMs)}ms
            </span>
          )}
        </motion.div>
      </AnimatePresence>

      {/* Inference stats */}
      <div className="model-stats-row">
        <div className="model-stat">
          <span className="model-stat-label">DETECT</span>
          <span className="model-stat-value">{detectionMs > 0 ? `${Math.round(detectionMs)}ms` : '—'}</span>
        </div>
        <div className="model-stat">
          <span className="model-stat-label">RECOG</span>
          <span className="model-stat-value">{inferenceMs > 0 ? `${Math.round(inferenceMs)}ms` : '—'}</span>
        </div>
        {lastSimilarity !== undefined && lastSimilarity > 0 && (
          <div className="model-stat">
            <span className="model-stat-label">SCORE</span>
            <span className="model-stat-value" style={{ color: lastSimilarity >= threshold ? '#10b981' : 'var(--text-muted)' }}>
              {(lastSimilarity * 100).toFixed(1)}%
            </span>
          </div>
        )}
      </div>

      {detectionMs > 0 && (
        <div className={`performance-advisory ${needsSpeedMode ? 'performance-advisory--slow' : ''}`}>
          <span>{needsSpeedMode ? 'PERFORMANCE NOTE' : 'LIVE PERFORMANCE'}</span>
          <p>
            {needsSpeedMode
              ? `Face analysis is taking ${Math.round(detectionMs)} ms per frame. On this machine, BUFFALO_S will reduce response time; changing models re-extracts the watchlist automatically.`
              : `Face analysis is responding in ${Math.round(detectionMs)} ms per frame. The active model is suitable for live monitoring.`}
          </p>
        </div>
      )}

      <div className="panel-divider" />

      {/* Model selector */}
      <div className="panel-label" style={{ marginBottom: 6 }}>SELECT MODEL</div>
      <div className="model-list">
        {models.map((m) => {
          const isActive = m.id === activeModel;
          return (
            <button
              key={m.id}
              id={`btn-model-${m.id}`}
              className={`model-option-btn ${isActive ? 'model-option-btn--active' : ''}`}
              onClick={() => handleSwitch(m.id)}
              disabled={switching}
              title={m.description}
            >
              <div className="model-option-header">
                <span className="model-option-active-dot" style={{
                  background: isActive ? '#00e5ff' : 'transparent',
                  border: `1.5px solid ${isActive ? '#00e5ff' : 'var(--border-dim)'}`,
                }} />
                <span className="model-option-name">{m.name}</span>
                <span className="model-speed-chip" style={{ color: SPEED_COLORS[m.speed] }}>
                  {m.speed}
                </span>
              </div>
              <div className="model-option-meta">
                <span>{m.backbone}</span>
                <span style={{ color: '#00e5ff', opacity: 0.7 }}>· {m.metric}</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Switch status */}
      <AnimatePresence>
        {switching && (
          <motion.div
            className="model-switch-status"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <div className="model-switch-spinner" />
            <span className="mono" style={{ color: '#f59e0b', fontSize: 10 }}>
              LOADING MODEL — MAY TAKE 5–30s
            </span>
          </motion.div>
        )}
        {switchError && (
          <motion.div
            className="error-msg"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            style={{ fontSize: 10 }}
          >
            {switchError}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="panel-divider" />

      {/* Similarity threshold */}
      <div className="panel-label" style={{ marginBottom: 4 }}>MATCH THRESHOLD</div>
      <div className="threshold-row">
        <input
          id="threshold-slider"
          type="range"
          min="0.10"
          max="0.80"
          step="0.01"
          value={threshold}
          onChange={(e) => { setThreshold(parseFloat(e.target.value)); setThresholdDirty(true); }}
          className="threshold-slider"
          style={{ '--thumb-color': thresholdColor } as React.CSSProperties}
        />
        <span className="threshold-value mono" style={{ color: thresholdColor }}>
          {(threshold * 100).toFixed(0)}%
        </span>
      </div>
      <div className="threshold-hint mono">
        {threshold < 0.25
          ? '⚠ VERY LOW — false positives likely'
          : threshold > 0.55
          ? '⚠ HIGH — may miss valid matches'
          : '✓ CALIBRATED RANGE'}
      </div>
      {thresholdDirty && (
        <button
          id="btn-save-threshold"
          className="hud-btn hud-btn--primary"
          onClick={saveThreshold}
          disabled={savingThreshold}
          style={{ fontSize: 9, padding: '5px 10px', marginTop: 4 }}
        >
          {savingThreshold ? 'SAVING...' : 'APPLY THRESHOLD'}
        </button>
      )}
      
      <div className="modal-actions" style={{ marginTop: '15px' }}>
        <button className="hud-btn" onClick={onClose}>CLOSE</button>
      </div>

      </motion.div>
    </div>
  );
}
