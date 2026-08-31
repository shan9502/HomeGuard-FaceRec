// components/WatchlistPanel.tsx — Left panel: manage watchlist subjects

import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import type { WatchlistSubject } from '../types';

const API = 'http://localhost:8000';

export function WatchlistPanel() {
  const [subjects, setSubjects] = useState<WatchlistSubject[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [selectedSubject, setSelectedSubject] = useState<WatchlistSubject | null>(null);
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'name'>('recent');

  const fetchSubjects = async () => {
    try {
      const res = await fetch(`${API}/watchlist/subjects`);
      if (res.ok) {
        const data = await res.json();
        setSubjects(data.subjects ?? []);
      }
    } catch { /* backend not up */ }
  };

  useEffect(() => { fetchSubjects(); }, []);

  const visibleSubjects = subjects
    .filter((subject) => `${subject.name} ${subject.notes}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => sortBy === 'name'
      ? a.name.localeCompare(b.name)
      : new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`Delete "${name}" from watchlist?`)) return;
    await fetch(`${API}/watchlist/subjects/${id}`, { method: 'DELETE' });
    fetchSubjects();
  };

  return (
    <div className="side-panel watchlist-panel">
      <div className="panel-header panel-header--row">
        <div>
          <span className="panel-title">WATCHLIST</span>
          <span className="panel-kicker">REFERENCE IDENTITIES</span>
        </div>
        <button className="icon-btn" onClick={fetchSubjects} title="Refresh watchlist" aria-label="Refresh watchlist">↻</button>
        <div className="panel-header-line" />
      </div>

      <div className="panel-metrics">
        <div className="mini-metric"><span>SUBJECTS</span><strong>{subjects.length}</strong></div>
        <div className="mini-metric"><span>REFERENCES</span><strong>{subjects.reduce((total, subject) => total + subject.reference_count, 0)}</strong></div>
      </div>

      <button
        id="btn-add-subject"
        className="hud-btn hud-btn--primary w-full"
        onClick={() => setShowAdd(true)}
      >
        + NEW SUBJECT
      </button>

      <div className="panel-tools">
        <input
          className="hud-input panel-search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search identities…"
          aria-label="Search watchlist"
        />
        <select className="hud-select panel-sort" value={sortBy} onChange={(event) => setSortBy(event.target.value as 'recent' | 'name')} aria-label="Sort watchlist">
          <option value="recent">RECENT</option>
          <option value="name">A–Z</option>
        </select>
      </div>

      <div className="watchlist-list">
        <AnimatePresence>
          {visibleSubjects.length === 0 && (
            <motion.div
              className="empty-state"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
            >
              <span className="mono">{subjects.length ? 'NO MATCHING SUBJECTS' : 'NO SUBJECTS REGISTERED'}</span>
              <small>{subjects.length ? 'Try a different search' : 'Upload reference images to add a subject'}</small>
            </motion.div>
          )}
          {visibleSubjects.map((s, i) => (
            <motion.div
              key={s.id}
              className="watchlist-item"
              onClick={() => setSelectedSubject(s)}
              role="button"
              tabIndex={0}
              onKeyDown={(event) => event.key === 'Enter' && setSelectedSubject(s)}
              initial={{ opacity: 0, x: -16 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -16 }}
              transition={{ delay: i * 0.04 }}
            >
              <div className="watchlist-item-avatar">
                <img
                  src={`${API}/watchlist/subjects/${s.id}/thumbnail`}
                  alt={s.name}
                  onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                />
                <span className="avatar-fallback mono">{s.name.charAt(0).toUpperCase()}</span>
              </div>
              <div className="watchlist-item-info">
                <span className="watchlist-item-name">{s.name.toUpperCase()}</span>
                <span className="watchlist-item-meta mono">
                  {s.reference_count} REF · {new Date(s.created_at).toLocaleDateString()}
                </span>
                {s.notes && (
                  <span className="watchlist-item-notes">{s.notes}</span>
                )}
                <button className="watchlist-item-view" onClick={(event) => { event.stopPropagation(); setSelectedSubject(s); }}>VIEW FILE</button>
              </div>
              <button
                className="watchlist-item-delete"
                onClick={(event) => { event.stopPropagation(); handleDelete(s.id, s.name); }}
                title="Delete subject"
              >
                ✕
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {showAdd && (
        <AddSubjectModal
          onClose={() => { setShowAdd(false); fetchSubjects(); }}
        />
      )}

      {selectedSubject && (
        <SubjectDetailModal
          subject={selectedSubject}
          onClose={() => { setSelectedSubject(null); fetchSubjects(); }}
        />
      )}
    </div>
  );
}


// ── Add Subject Modal ──────────────────────────────────────────────────────

function AddSubjectModal({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async () => {
    if (!name.trim()) return setError('Name is required.');
    if (files.length === 0) return setError('Upload at least one reference image.');

    setUploading(true);
    setError(null);

    const form = new FormData();
    form.append('name', name.trim());
    form.append('notes', notes.trim());
    files.forEach((f) => form.append('images', f));

    try {
      const res = await fetch(`${API}/watchlist/subjects`, {
        method: 'POST',
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail ?? 'Upload failed');
      setSuccess(true);
      setTimeout(onClose, 1200);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <motion.div
        className="modal-box"
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.9, opacity: 0 }}
      >
        <div className="modal-header">
          <span className="panel-title">ADD WATCHLIST SUBJECT</span>
          <button className="modal-close" onClick={onClose} id="btn-close-add-subject">✕</button>
        </div>

        {success ? (
          <div className="modal-step modal-step--center">
            <div className="success-icon">✓</div>
            <span className="mono" style={{ color: '#10b981' }}>SUBJECT ADDED</span>
            <small className="hint-text">Reference embeddings are ready. The next live frame will be evaluated immediately.</small>
          </div>
        ) : (
          <div className="modal-step">
            <label className="panel-label" htmlFor="subject-name">NAME / IDENTIFIER</label>
            <input
              id="subject-name"
              className="hud-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Subject name..."
              autoFocus
            />

            <label className="panel-label" htmlFor="subject-notes">NOTES</label>
            <textarea
              id="subject-notes"
              className="hud-input hud-textarea"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional notes..."
              rows={2}
            />

            <label className="panel-label">REFERENCE IMAGES</label>
            <div className="file-drop-zone" onClick={() => fileRef.current?.click()}>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
              />
              {files.length === 0 ? (
                <span className="mono">CLICK TO SELECT IMAGES</span>
              ) : (
                <span className="mono">{files.length} IMAGE{files.length > 1 ? 'S' : ''} SELECTED</span>
              )}
            </div>
            <small className="hint-text">Upload 2–8 clear face photos for best accuracy</small>

            {error && <div className="error-msg">{error}</div>}

            <div className="modal-actions">
              <button className="hud-btn" onClick={onClose} disabled={uploading}>CANCEL</button>
              <button
                id="btn-submit-subject"
                className="hud-btn hud-btn--primary"
                onClick={handleSubmit}
                disabled={uploading || !name.trim() || files.length === 0}
              >
                {uploading ? 'PROCESSING...' : 'CREATE ENTRY'}
              </button>
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );
}

// ── Subject file / additional references ─────────────────────────────────

interface SubjectDetail extends WatchlistSubject {
  reference_image_paths: string[];
}

function SubjectDetailModal({ subject, onClose }: { subject: WatchlistSubject; onClose: () => void }) {
  const [detail, setDetail] = useState<SubjectDetail | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadDetail = async () => {
    try {
      const response = await fetch(`${API}/watchlist/subjects/${subject.id}`);
      if (response.ok) setDetail(await response.json());
    } catch { setError('Could not load this subject file.'); }
  };

  useEffect(() => { loadDetail(); }, [subject.id]);

  const addReferences = async () => {
    if (!files.length) return;
    setUploading(true);
    setError(null);
    setMessage(null);
    try {
      const form = new FormData();
      files.forEach((file) => form.append('images', file));
      const response = await fetch(`${API}/watchlist/subjects/${subject.id}/images`, { method: 'POST', body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || 'Could not add reference images.');
      setFiles([]);
      setMessage('Reference images added. The subject embedding has been refreshed.');
      await loadDetail();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not add reference images.');
    } finally {
      setUploading(false);
    }
  };

  const references = detail?.reference_image_paths ?? Array.from({ length: subject.reference_count });

  return (
    <div className="modal-backdrop" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <motion.div className="modal-box subject-detail-modal" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 16 }}>
        <div className="modal-header">
          <div>
            <span className="panel-title">SUBJECT FILE</span>
            <span className="subject-detail-name">{subject.name}</span>
          </div>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>

        <div className="subject-detail-meta">
          <span><strong>{references.length}</strong> REFERENCE PHOTOS</span>
          <span>ENROLLED {new Date(subject.created_at).toLocaleDateString()}</span>
        </div>
        {subject.notes && <p className="subject-detail-notes">{subject.notes}</p>}

        <div className="subject-reference-grid">
          {references.map((_, index) => (
            <a key={index} href={`${API}/watchlist/subjects/${subject.id}/images/${index}`} target="_blank" rel="noopener noreferrer">
              <img src={`${API}/watchlist/subjects/${subject.id}/images/${index}`} alt={`${subject.name} reference ${index + 1}`} />
              <span>REF {String(index + 1).padStart(2, '0')}</span>
            </a>
          ))}
          {!references.length && <div className="empty-state"><span className="mono">NO REFERENCE FILES</span></div>}
        </div>

        <div className="panel-divider" />
        <span className="panel-label">ADD REFERENCE PHOTOS</span>
        <div className="file-drop-zone file-drop-zone--compact" onClick={() => fileRef.current?.click()}>
          <input ref={fileRef} type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={(event) => setFiles(Array.from(event.target.files ?? []))} />
          <span className="mono">{files.length ? `${files.length} NEW IMAGE${files.length > 1 ? 'S' : ''} SELECTED` : 'SELECT CLEAR FACE PHOTOS'}</span>
        </div>
        <small className="hint-text">New photos are merged into the existing subject embedding; use varied, well-lit angles.</small>
        {message && <div className="success-msg">{message}</div>}
        {error && <div className="error-msg">{error}</div>}
        <div className="modal-actions"><button className="hud-btn" onClick={onClose}>CLOSE</button><button className="hud-btn hud-btn--primary" onClick={addReferences} disabled={!files.length || uploading}>{uploading ? 'UPDATING…' : 'ADD PHOTOS'}</button></div>
      </motion.div>
    </div>
  );
}
