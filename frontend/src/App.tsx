// App.tsx — [Nano] Face Recognition System

import { useState, useCallback, useEffect } from 'react';
import { AnimatePresence } from 'framer-motion';

import { useWebSocket } from './hooks/useWebSocket';
import { useEvents } from './hooks/useEvents';

import { HUDLayout } from './components/HUDLayout';
import { CameraGrid } from './components/CameraGrid';
import { WatchlistPanel } from './components/WatchlistPanel';
import { EventSidebar } from './components/EventSidebar';
import { InvestigationModal } from './components/InvestigationModal';
import { TelemetryBar } from './components/TelemetryBar';
import { IdentityPanel } from './components/IdentityPanel';
import { ConfigurationModal } from './components/ConfigurationModal';

import type {
  RecognitionFrame,
  RecognitionStatus,
  FaceResult,
  MatchEvent,
  ChannelStatus,
  WSState,
} from './types';

const WS_URL = 'ws://localhost:8000/ws/recognize';
const API = 'http://localhost:8000';

function computeGlobalStatus(faces: FaceResult[]): RecognitionStatus {
  if (!faces.length) return 'SCANNING';
  if (faces.some((f) => f.status === 'POTENTIAL_MATCH')) return 'POTENTIAL_MATCH';
  if (faces.some((f) => f.status === 'ANALYZING')) return 'ANALYZING';
  if (faces.some((f) => f.status === 'UNKNOWN')) return 'UNKNOWN';
  if (faces.some((f) => f.status === 'FACE_DETECTED')) return 'FACE_DETECTED';
  return 'SCANNING';
}

export default function App() {
  // Recognition state
  const [latestFrame, setLatestFrame] = useState<RecognitionFrame | null>(null);
  const [wsState, setWsState] = useState<WSState>('closed');
  const [channels, setChannels] = useState<ChannelStatus[]>([]);
  const [cameraEnabled, setCameraEnabled] = useState(true);

  // UI state
  const [selectedEvent, setSelectedEvent] = useState<MatchEvent | null>(null);
  const [isConfigOpen, setIsConfigOpen] = useState(false);

  // Events
  const { events, stats, markReviewed, archiveEvent, deleteEvent, clearAllEvents } = useEvents(3000);

  // WebSocket
  const { sendFrame, frameInFlight, roundTripMs, lastResponseAt } = useWebSocket({
    url: WS_URL,
    onFrame: useCallback((frame: RecognitionFrame) => {
      setLatestFrame(frame);
    }, []),
    onStateChange: useCallback((s: WSState) => {
      setWsState(s);
    }, []),
    enabled: true,
  });

  const loadChannels = useCallback(async () => {
    try {
      const res = await fetch(`${API}/channels`);
      if (res.ok) {
        const data = await res.json();
        setChannels(data.channels ?? []);
      }
    } catch { /* backend not up */ }
  }, []);

  // Load channel status
  useEffect(() => {
    loadChannels();
    const id = setInterval(loadChannels, 5000);
    return () => clearInterval(id);
  }, [loadChannels]);


  const faces = latestFrame?.faces ?? [];
  const globalStatus = faces.length > 0
    ? computeGlobalStatus(faces)
    : wsState === 'open'
      ? 'SCANNING'
      : 'IDLE';

  const pipelineDetail = !cameraEnabled
    ? 'Sensor paused — start the sensor to resume live recognition.'
    : wsState !== 'open'
      ? 'Waiting for a connection to the local recognition service.'
      : frameInFlight
        ? `Analyzing the latest live frame${roundTripMs ? ` · last response ${roundTripMs} ms` : ''}.`
        : !lastResponseAt
          ? 'Connected — waiting for the first analysis response.'
          : faces.length === 0
            ? 'Live frames are being analyzed. No clear face is visible in the current frame.'
            : 'Latest recognition result received from the local engine.';

  return (
    <>
      <HUDLayout wsState={wsState}>
        {/* Left: Watchlist */}
        <WatchlistPanel />

        {/* Center: Camera viewport */}
        <div style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', flex: 1 }}>
          <CameraGrid
            sendFrame={sendFrame}
            faces={faces}
            cameraEnabled={cameraEnabled}
            onToggleCamera={useCallback(() => setCameraEnabled((prev) => !prev), [])}
            channels={channels}
            onChannelsChanged={loadChannels}
          />

          {/* Below camera: current result + operator controls */}
          <section className="analysis-dock" aria-label="Recognition analysis">
            <div className="analysis-dock__identity">
              <IdentityPanel
                faces={faces}
                globalStatus={globalStatus}
                pipelineDetail={pipelineDetail}
                frameInFlight={frameInFlight}
                roundTripMs={roundTripMs}
              />
            </div>
            <div className="analysis-dock__actions">
              <div className="dock-summary">
                <span className="panel-label">ENGINE</span>
                <span className="dock-summary__value mono">{latestFrame?.model_name || 'STANDBY'}</span>
                <span className={`connection-pill connection-pill--${wsState}`}>{wsState === 'open' ? 'LINKED' : wsState.toUpperCase()}</span>
              </div>
              <button
                className="hud-btn hud-btn--primary"
                onClick={() => setIsConfigOpen(true)}
              >
                ENGINE SETTINGS
              </button>
            </div>
          </section>
        </div>

        {/* Right: Event sidebar */}
        <EventSidebar
          events={events}
          stats={stats}
          onSelectEvent={setSelectedEvent}
          onMarkReviewed={markReviewed}
          onArchive={archiveEvent}
          onDelete={deleteEvent}
          onClearAll={clearAllEvents}
        />
      </HUDLayout>

      {/* Bottom telemetry bar */}
      <TelemetryBar
        fps={latestFrame?.fps ?? 0}
        detectionMs={latestFrame?.detection_ms ?? 0}
        recognitionMs={latestFrame?.recognition_ms ?? 0}
        faissMs={latestFrame?.faiss_ms ?? 0}
        wsState={wsState}
        modelName={latestFrame?.model_name ?? ''}
        frameIndex={latestFrame?.frame_index ?? 0}
        channels={channels}
        eventCount={stats.total}
        unreviewed={stats.unreviewed}
      />

      {/* Investigation modal */}
      <AnimatePresence>
        {selectedEvent && (
          <InvestigationModal
            event={selectedEvent}
            onClose={() => setSelectedEvent(null)}
            onMarkReviewed={(id) => { markReviewed(id); setSelectedEvent(null); }}
            onArchive={(id) => { archiveEvent(id); setSelectedEvent(null); }}
          />
        )}
      </AnimatePresence>

      {/* Configuration modal */}
      <AnimatePresence>
        {isConfigOpen && (
          <ConfigurationModal
            inferenceMs={latestFrame?.recognition_ms ?? 0}
            detectionMs={latestFrame?.detection_ms ?? 0}
            lastSimilarity={faces.reduce((max, f) => Math.max(max, f.similarity), 0)}
            onClose={() => setIsConfigOpen(false)}
          />
        )}
      </AnimatePresence>
    </>
  );
}
