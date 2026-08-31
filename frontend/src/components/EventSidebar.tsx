// components/EventSidebar.tsx — Right panel: live event stream

import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import type { EventStats, MatchEvent } from '../types';

const API = 'http://localhost:8000';

interface EventSidebarProps {
  events: MatchEvent[];
  stats: EventStats;
  onSelectEvent: (event: MatchEvent) => void;
  onMarkReviewed: (id: string) => void;
  onArchive: (id: string) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const s = Math.floor(diff / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return new Date(iso).toLocaleDateString();
}

export function EventSidebar({ events, stats, onSelectEvent, onMarkReviewed, onArchive, onDelete, onClearAll }: EventSidebarProps) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [filter, setFilter] = useState<'active' | 'new' | 'archived'>('active');
  const [query, setQuery] = useState('');

  const handleClearAll = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      setTimeout(() => setConfirmClear(false), 3000);
    } else {
      setConfirmClear(false);
      onClearAll();
    }
  };

  const visibleEvents = events.filter((event) => {
    const matchesFilter = filter === 'new'
      ? !event.reviewed && !event.archived
      : filter === 'archived'
      ? event.archived
      : !event.archived;
    return matchesFilter && `${event.subject_name} ${event.event_id} ${event.channel_id}`.toLowerCase().includes(query.trim().toLowerCase());
  });

  return (
    <div className="side-panel event-sidebar">
      <div className="panel-header">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <span className="panel-title">LIVE EVENTS</span>
            <span className="panel-kicker">EVIDENCE INBOX</span>
          </div>
          {events.length > 0 && (
            <button
              className="event-action-btn"
              onClick={handleClearAll}
              style={{
                fontSize: '8px',
                padding: '2px 6px',
                background: confirmClear ? 'rgba(239,68,68,0.2)' : 'transparent',
                borderColor: confirmClear ? '#ef4444' : 'var(--border-dim)',
                color: confirmClear ? '#ef4444' : 'var(--text-muted)',
                transition: 'all 0.2s ease',
              }}
              title={confirmClear ? 'Click again to confirm' : 'Clear all events'}
            >
              {confirmClear ? '⚠ CONFIRM' : 'CLEAR ALL'}
            </button>
          )}
        </div>
        <div className="panel-header-line" />
      </div>

      {/* Stats row */}
      <div className="event-stats-row">
        <div className="event-stat">
          <span className="event-stat-value" style={{ color: '#ef4444' }}>{stats.unreviewed}</span>
          <span className="event-stat-label">NEW</span>
        </div>
        <div className="event-stat">
          <span className="event-stat-value" style={{ color: '#f59e0b' }}>{stats.potential_matches}</span>
          <span className="event-stat-label">MATCHES</span>
        </div>
        <div className="event-stat">
          <span className="event-stat-value" style={{ color: '#4b5563' }}>{stats.total}</span>
          <span className="event-stat-label">TOTAL</span>
        </div>
      </div>

      <div className="event-policy-note">
        <span>EVENT POLICY</span>
        <small>MAX 2 / SUBJECT / 2 HRS · 1 HR MINIMUM GAP</small>
      </div>

      <div className="panel-divider" />

      <div className="event-filter-tabs" role="tablist" aria-label="Event filters">
        {(['active', 'new', 'archived'] as const).map((option) => (
          <button key={option} className={`event-filter-tab ${filter === option ? 'event-filter-tab--active' : ''}`} onClick={() => setFilter(option)} role="tab" aria-selected={filter === option}>
            {option === 'active' ? 'ACTIVE' : option.toUpperCase()}
            {option === 'new' && stats.unreviewed > 0 ? <span>{stats.unreviewed}</span> : null}
          </button>
        ))}
      </div>
      <input className="hud-input panel-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search event or subject…" aria-label="Search events" />

      <div className="event-list">
        <AnimatePresence mode="popLayout">
          {visibleEvents.length === 0 && (
            <motion.div
              className="empty-state"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
            >
              <span className="mono">{events.length ? 'NO EVENTS IN THIS VIEW' : 'NO EVENTS'}</span>
              <small>{events.length ? 'Change the filters or search terms' : 'Watchlist matches will appear here'}</small>
            </motion.div>
          )}
          {visibleEvents.map((event) => (
            <motion.div
              key={event.event_id}
              layout
              initial={{ opacity: 0, x: 24, scale: 0.97 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 24 }}
              transition={{ type: 'spring', stiffness: 300, damping: 28 }}
              className={`event-card ${!event.reviewed ? 'event-card--new' : ''} ${event.archived ? 'event-card--archived' : ''}`}
              onClick={() => onSelectEvent(event)}
            >
              <div className="event-card-header">
                <div className="event-card-status-dot" style={{
                  backgroundColor: event.status === 'POTENTIAL_MATCH' ? '#f59e0b' : '#4b5563'
                }} />
                <span className="event-card-id mono">{event.event_id}</span>
                {!event.reviewed && <span className="new-badge">NEW</span>}
              </div>

              <div className="event-card-time mono">{timeAgo(event.timestamp)}</div>

              <div className="event-card-subject">{event.subject_name.toUpperCase()}</div>

              <div className="event-card-meta">
                <span className="mono">{event.channel_id}</span>
                <span className="mono" style={{ color: '#f59e0b' }}>
                  {(event.similarity * 100).toFixed(1)}%
                </span>
              </div>

              {event.image_count > 0 && (
                <div className="event-card-images">
                  {Array.from({ length: Math.min(event.image_count, 4) }).map((_, i) => (
                    <img
                      key={i}
                      src={`${API}/events/${event.event_id}/images/${i}`}
                      alt={`Evidence ${i + 1}`}
                      className="event-thumb"
                      loading="lazy"
                    />
                  ))}
                </div>
              )}

              <div className="event-card-actions" onClick={(e) => e.stopPropagation()}>
                {!event.reviewed && (
                  <button
                    className="event-action-btn"
                    onClick={() => onMarkReviewed(event.event_id)}
                  >
                    REVIEW
                  </button>
                )}
                <button
                  className="event-action-btn"
                  onClick={() => onArchive(event.event_id)}
                >
                  ARCHIVE
                </button>
                <button
                  className="event-action-btn"
                  onClick={() => onDelete(event.event_id)}
                  style={{ color: '#ef4444', borderColor: 'rgba(239,68,68,0.3)' }}
                  title="Delete event permanently"
                >
                  DELETE
                </button>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}
