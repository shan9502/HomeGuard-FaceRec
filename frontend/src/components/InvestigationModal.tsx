// components/InvestigationModal.tsx — Forensic event investigation view

import { motion } from 'framer-motion';
import type { MatchEvent } from '../types';

const API = 'http://localhost:8000';

interface InvestigationModalProps {
  event: MatchEvent;
  onClose: () => void;
  onMarkReviewed: (id: string) => void;
  onArchive: (id: string) => void;
}

function MetaRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="invest-meta-row">
      <span className="invest-meta-label">{label}</span>
      <span className="invest-meta-value mono">{value}</span>
    </div>
  );
}

export function InvestigationModal({
  event,
  onClose,
  onMarkReviewed,
  onArchive,
}: InvestigationModalProps) {
  const ts = new Date(event.timestamp);

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        className="modal-box invest-modal"
        initial={{ scale: 0.93, opacity: 0, y: 20 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.93, opacity: 0, y: 20 }}
        transition={{ type: 'spring', stiffness: 280, damping: 26 }}
      >
        {/* Header */}
        <div className="modal-header">
          <div>
            <span className="panel-title">EVENT {event.event_id}</span>
            <div className="invest-status-line">
              <span
                className="invest-status-badge"
                style={{ color: event.status === 'POTENTIAL_MATCH' ? '#f59e0b' : '#4b5563' }}
              >
                ● {event.status.replace('_', ' ')}
              </span>
              {event.reviewed && <span className="invest-reviewed-badge">✓ REVIEWED</span>}
            </div>
          </div>
          <button className="modal-close" onClick={onClose} id="btn-close-investigation">✕</button>
        </div>

        <div className="invest-content">
          {/* Metadata */}
          <div className="invest-meta">
            <MetaRow label="TIME" value={ts.toLocaleString()} />
            <MetaRow label="CHANNEL" value={`${event.channel_id} · ${event.channel_name}`} />
            <MetaRow label="SUBJECT" value={event.subject_name.toUpperCase()} />
            <MetaRow label="SIMILARITY" value={`${(event.similarity * 100).toFixed(2)}%`} />
            <MetaRow label="MODEL" value={event.model_name.toUpperCase()} />
            <MetaRow label="SUBJECT ID" value={event.subject_id} />
          </div>

          {/* Evidence images */}
          {event.image_count > 0 && (
            <div className="invest-section">
              <div className="invest-section-title">EVIDENCE FRAMES</div>
              <div className="invest-images">
                {Array.from({ length: event.image_count }).map((_, i) => (
                  <a
                    key={i}
                    href={`${API}/events/${event.event_id}/images/${i}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="invest-image-link"
                  >
                    <img
                      src={`${API}/events/${event.event_id}/images/${i}`}
                      alt={`Frame ${i + 1}`}
                      className="invest-image"
                    />
                    <span className="invest-image-label mono">FRAME {String(i + 1).padStart(2, '0')}</span>
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Evidence video */}
          {event.video && (
            <div className="invest-section">
              <div className="invest-section-title">
                EVIDENCE VIDEO
                <span className="mono" style={{ fontSize: 11, opacity: 0.6, marginLeft: 8 }}>
                  {(event.video.size_bytes / (1024 * 1024)).toFixed(1)} MB
                </span>
              </div>
              <video
                className="invest-video"
                controls
                autoPlay
                muted
                loop
                playsInline
                src={`${API}/events/${event.event_id}/video`}
                preload="metadata"
              />
            </div>
          )}

          {/* Integrity hashes */}
          {(event.images.length > 0 || event.video) && (
            <div className="invest-section">
              <div className="invest-section-title">INTEGRITY HASHES (SHA-256)</div>
              <div className="invest-hashes">
                {event.images.map((img) => (
                  <div key={img.filename} className="hash-row mono">
                    <span className="hash-filename">{img.filename}</span>
                    <span className="hash-value">{img.sha256.slice(0, 20)}…</span>
                  </div>
                ))}
                {event.video && (
                  <div className="hash-row mono">
                    <span className="hash-filename">{event.video.filename}</span>
                    <span className="hash-value">{event.video.sha256.slice(0, 20)}…</span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="modal-actions invest-actions">
          {!event.reviewed && (
            <button
              id="btn-mark-reviewed"
              className="hud-btn hud-btn--primary"
              onClick={() => { onMarkReviewed(event.event_id); onClose(); }}
            >
              MARK REVIEWED
            </button>
          )}
          <button
            id="btn-archive-event"
            className="hud-btn"
            onClick={() => { onArchive(event.event_id); onClose(); }}
          >
            ARCHIVE
          </button>
          <button className="hud-btn" onClick={onClose}>CLOSE</button>
        </div>
      </motion.div>
    </div>
  );
}
