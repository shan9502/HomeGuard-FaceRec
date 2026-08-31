// components/CameraGrid.tsx — Nine-slot local camera workspace and channel controls

import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { CameraViewport } from './CameraViewport';
import type { ChannelStatus, FaceResult } from '../types';

const API = 'http://localhost:8000';

interface CameraGridProps {
  sendFrame: (blob: Blob) => boolean;
  faces: FaceResult[];
  cameraEnabled: boolean;
  onToggleCamera: () => void;
  channels: ChannelStatus[];
  onChannelsChanged: () => void | Promise<void>;
}

export function CameraGrid({
  sendFrame, faces, cameraEnabled, onToggleCamera, channels, onChannelsChanged,
}: CameraGridProps) {
  const [isManagerOpen, setIsManagerOpen] = useState(false);
  const [gridSize, setGridSize] = useState<1 | 4 | 9>(9);

  // CAM-01 is the browser sensor that powers live recognition. Additional
  // backend channels are displayed as independent monitoring feeds.
  const extraChannels = useMemo(
    () => channels.filter((channel) => channel.channel_id !== 'CAM-01').slice(0, gridSize - 1),
    [channels, gridSize],
  );
  const emptySlotCount = gridSize - 1 - extraChannels.length;

  return (
    <section className="camera-grid-workspace" aria-label="Camera monitoring grid">
      <div className="camera-grid-header">
        <div>
          <span className="panel-title">CAMERA MATRIX</span>
          <span className="panel-kicker">{1 + extraChannels.length} / {gridSize} MONITORING SLOTS</span>
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <div style={{ display: 'flex', gap: '4px', marginRight: '8px' }}>
            <button className={`hud-btn ${gridSize === 1 ? 'hud-btn--primary' : ''}`} onClick={() => setGridSize(1)}>1</button>
            <button className={`hud-btn ${gridSize === 4 ? 'hud-btn--primary' : ''}`} onClick={() => setGridSize(4)}>4</button>
            <button className={`hud-btn ${gridSize === 9 ? 'hud-btn--primary' : ''}`} onClick={() => setGridSize(9)}>9</button>
          </div>
          <button className="hud-btn hud-btn--primary" onClick={() => setIsManagerOpen(true)}>+ ADD CAMERA</button>
        </div>
      </div>

      <div className="camera-grid" style={{
        gridTemplateColumns: `repeat(${Math.sqrt(gridSize)}, minmax(0, 1fr))`,
        gridTemplateRows: `repeat(${Math.sqrt(gridSize)}, minmax(0, 1fr))`
      }}>
        <div className="camera-grid__primary">
          <CameraViewport
            sendFrame={sendFrame}
            faces={faces}
            cameraEnabled={cameraEnabled}
            onToggleCamera={onToggleCamera}
          />
        </div>

        {extraChannels.map((channel) => (
          <ChannelTile key={channel.channel_id} channel={channel} onChanged={onChannelsChanged} />
        ))}

        {Array.from({ length: emptySlotCount }).map((_, index) => (
          <button key={`empty-${index}`} className="camera-grid__empty-slot" onClick={() => setIsManagerOpen(true)}>
            <span>+</span>
            <strong>ADD CHANNEL</strong>
            <small>SLOT {String(extraChannels.length + index + 2).padStart(2, '0')}</small>
          </button>
        ))}
      </div>

      {isManagerOpen && (
        <ChannelManagerModal
          channels={channels}
          onClose={() => setIsManagerOpen(false)}
          onChanged={onChannelsChanged}
        />
      )}
    </section>
  );
}

function ChannelTile({ channel, onChanged }: { channel: ChannelStatus; onChanged: () => void | Promise<void> }) {
  const [refreshToken, setRefreshToken] = useState(Date.now());
  const [snapshotFailed, setSnapshotFailed] = useState(false);
  const [changing, setChanging] = useState(false);

  useEffect(() => {
    setSnapshotFailed(false);
    if (!channel.running) return;
    const refresh = () => setRefreshToken(Date.now());
    refresh();
    const id = window.setInterval(refresh, 500);
    return () => window.clearInterval(id);
  }, [channel.channel_id, channel.running]);

  const toggleChannel = async () => {
    setChanging(true);
    try {
      await fetch(`${API}/channels/${channel.channel_id}/${channel.running ? 'stop' : 'start'}`, { method: 'POST' });
      await onChanged();
    } finally {
      setChanging(false);
    }
  };

  return (
    <article className={`channel-tile ${channel.running ? 'channel-tile--live' : ''}`}>
      <div className="channel-tile__header">
        <div>
          <span className="channel-tile__id">{channel.channel_id}</span>
          <span className="channel-tile__name">{channel.name}</span>
        </div>
        <span className={`channel-state ${channel.running ? 'channel-state--live' : 'channel-state--off'}`}>
          {channel.running ? 'LIVE' : 'OFFLINE'}
        </span>
      </div>

      <div className="channel-tile__feed">
        {channel.running && !snapshotFailed ? (
          <img
            src={`${API}/channels/${encodeURIComponent(channel.channel_id)}/snapshot?t=${refreshToken}`}
            alt={`${channel.name} live feed`}
            onError={() => setSnapshotFailed(true)}
          />
        ) : (
          <div className="channel-tile__placeholder">
            <span>{channel.error ? '!' : '◌'}</span>
            <strong>{channel.error ? 'SOURCE UNAVAILABLE' : 'CHANNEL STOPPED'}</strong>
            <small>{channel.error || channel.source}</small>
          </div>
        )}
      </div>

      <div className="channel-tile__footer">
        <span>{channel.running ? `${channel.fps} FPS` : 'READY TO START'}</span>
        <button className="event-action-btn" onClick={toggleChannel} disabled={changing}>
          {changing ? 'WORKING…' : channel.running ? 'STOP' : 'START'}
        </button>
      </div>
    </article>
  );
}

function ChannelManagerModal({
  channels, onClose, onChanged,
}: {
  channels: ChannelStatus[];
  onClose: () => void;
  onChanged: () => void | Promise<void>;
}) {
  const nextId = `CAM-${String(Math.max(1, ...channels.map((channel) => Number(channel.channel_id.match(/\d+$/)?.[0]) || 0)) + 1).padStart(2, '0')}`;
  const [channelId, setChannelId] = useState(nextId);
  const [name, setName] = useState('');
  const [source, setSource] = useState('1');
  const [width, setWidth] = useState('1280');
  const [height, setHeight] = useState('720');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => { await onChanged(); };

  const addChannel = async () => {
    if (!channelId.trim() || !name.trim() || !source.trim()) {
      setError('Camera ID, name, and source are required.');
      return;
    }
    if (channels.length >= 9) {
      setError('The nine monitoring slots are already in use. Remove a channel before adding another.');
      return;
    }
    setBusyId('new');
    setError(null);
    try {
      const form = new FormData();
      form.append('channel_id', channelId.trim().toUpperCase());
      form.append('name', name.trim());
      form.append('source', source.trim());
      form.append('width', width);
      form.append('height', height);
      const response = await fetch(`${API}/channels`, { method: 'POST', body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || 'Could not add camera channel.');
      await refresh();
      setName('');
      setSource('1');
      setChannelId(`CAM-${String(channels.length + 1).padStart(2, '0')}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not add camera channel.');
    } finally {
      setBusyId(null);
    }
  };

  const changeChannel = async (channel: ChannelStatus, action: 'start' | 'stop' | 'delete') => {
    if (action === 'delete' && !confirm(`Remove ${channel.name} (${channel.channel_id}) from the monitoring grid?`)) return;
    setBusyId(channel.channel_id);
    try {
      await fetch(
        action === 'delete' ? `${API}/channels/${channel.channel_id}` : `${API}/channels/${channel.channel_id}/${action}`,
        { method: action === 'delete' ? 'DELETE' : 'POST' },
      );
      await refresh();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="modal-backdrop" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <motion.div className="modal-box channel-manager-modal" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 16 }}>
        <div className="modal-header">
          <div>
            <span className="panel-title">CAMERA CHANNELS</span>
            <span className="panel-kicker">LOCAL INDEX · FILE · RTSP SOURCE</span>
          </div>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>

        <div className="channel-manager-list">
          {channels.map((channel) => (
            <div className="channel-manager-row" key={channel.channel_id}>
              <div><strong>{channel.channel_id}</strong><span>{channel.name} · {channel.source}</span></div>
              <div>
                <button className="event-action-btn" disabled={busyId === channel.channel_id} onClick={() => changeChannel(channel, channel.running ? 'stop' : 'start')}>{channel.running ? 'STOP' : 'START'}</button>
                {channel.channel_id !== 'CAM-01' && <button className="event-action-btn event-action-btn--danger" disabled={busyId === channel.channel_id} onClick={() => changeChannel(channel, 'delete')}>REMOVE</button>}
              </div>
            </div>
          ))}
        </div>

        <div className="panel-divider" />
        <span className="panel-label">ADD EXISTING CAMERA CHANNEL</span>
        <div className="channel-form-grid">
          <label><span>CAMERA ID</span><input className="hud-input" value={channelId} onChange={(event) => setChannelId(event.target.value)} /></label>
          <label><span>DISPLAY NAME</span><input className="hud-input" value={name} onChange={(event) => setName(event.target.value)} placeholder="Front entrance" /></label>
          <label className="channel-form-grid__wide"><span>SOURCE</span><input className="hud-input" value={source} onChange={(event) => setSource(event.target.value)} placeholder="0, rtsp://… or C:\\video.mp4" /><small>Use a device index (0, 1…), an RTSP URL, or a local video-file path.</small></label>
          <label><span>WIDTH</span><input className="hud-input" type="number" value={width} onChange={(event) => setWidth(event.target.value)} /></label>
          <label><span>HEIGHT</span><input className="hud-input" type="number" value={height} onChange={(event) => setHeight(event.target.value)} /></label>
        </div>
        {error && <div className="error-msg">{error}</div>}
        <div className="modal-actions"><button className="hud-btn" onClick={onClose}>CLOSE</button><button className="hud-btn hud-btn--primary" onClick={addChannel} disabled={busyId === 'new'}>{busyId === 'new' ? 'ADDING…' : 'ADD TO GRID'}</button></div>
      </motion.div>
    </div>
  );
}
