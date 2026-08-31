// components/HUDLayout.tsx — Outer HUD grid layout with resizable panels

import { motion } from 'framer-motion';
import { useRef, useState, useCallback, useEffect } from 'react';
import type { WSState } from '../hooks/useWebSocket';

interface HUDLayoutProps {
  children: React.ReactNode;
  wsState: WSState;
}

const MIN_PANEL_W = 160;
const MAX_PANEL_W = 520;
const DEFAULT_LEFT = 240;
const DEFAULT_RIGHT = 260;

export function HUDLayout({ children, wsState }: HUDLayoutProps) {
  const [leftW, setLeftW] = useState(DEFAULT_LEFT);
  const [rightW, setRightW] = useState(DEFAULT_RIGHT);
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef<'left' | 'right' | null>(null);
  const startXRef = useRef(0);
  const startWRef = useRef(0);

  const onMouseMove = useCallback((e: MouseEvent) => {
    if (!draggingRef.current) return;
    const delta = e.clientX - startXRef.current;
    if (draggingRef.current === 'left') {
      setLeftW(Math.max(MIN_PANEL_W, Math.min(MAX_PANEL_W, startWRef.current + delta)));
    } else {
      setRightW(Math.max(MIN_PANEL_W, Math.min(MAX_PANEL_W, startWRef.current - delta)));
    }
  }, []);

  const onMouseUp = useCallback(() => {
    draggingRef.current = null;
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  }, []);

  useEffect(() => {
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [onMouseMove, onMouseUp]);

  const startDrag = (side: 'left' | 'right', e: React.MouseEvent) => {
    e.preventDefault();
    draggingRef.current = side;
    startXRef.current = e.clientX;
    startWRef.current = side === 'left' ? leftW : rightW;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  };

  const childArray = Array.isArray(children)
    ? children as React.ReactNode[]
    : [children];

  return (
    <div className="hud-root">
      <div className="hud-bg-grid" aria-hidden="true" />

      {/* Header */}
      <header className="hud-header">
        <div className="hud-header-left">
          <motion.div
            className="system-status-dot"
            animate={{ opacity: [1, 0.3, 1] }}
            transition={{ duration: 2, repeat: Infinity }}
          />
          <span className="mono hud-header-text">[Nano] RECOGNITION SYSTEM</span>
          <button
            onClick={() => setLeftCollapsed(!leftCollapsed)}
            className="hud-btn"
            style={{ padding: '2px 6px', fontSize: '9px', marginLeft: '10px' }}
          >
            {leftCollapsed ? 'SHOW WATCHLIST' : 'HIDE WATCHLIST'}
          </button>
        </div>
        <div className="hud-header-center">
          <span className="mono hud-header-version">v2.0 · LOCAL · OFFLINE · NO CLOUD</span>
        </div>
        <div className="hud-header-right">
          <button
            onClick={() => setRightCollapsed(!rightCollapsed)}
            className="hud-btn"
            style={{ padding: '2px 6px', fontSize: '9px', marginRight: '10px' }}
          >
            {rightCollapsed ? 'SHOW EVENTS' : 'HIDE EVENTS'}
          </button>
          <LiveClock />
          <div
            className="ws-indicator"
            title={`WebSocket: ${wsState}`}
            style={{ '--ws-color': wsState === 'open' ? '#10b981' : wsState === 'connecting' ? '#f59e0b' : '#ef4444' } as React.CSSProperties}
          />
        </div>
      </header>

      <div className="hud-accent-line" aria-hidden="true" />

      {/* 3-column resizable content grid */}
      <main
        className="hud-content"
        ref={containerRef}
        style={{
          gridTemplateColumns: `${leftCollapsed ? '0px 0px' : `${leftW}px 4px`} 1fr ${rightCollapsed ? '0px 0px' : `4px ${rightW}px`}`,
        }}
      >
        {/* Left panel */}
        {!leftCollapsed && <div className="hud-col">{childArray[0]}</div>}
        {leftCollapsed && <div className="hud-grid-spacer" aria-hidden="true" />}

        {/* Left resize handle */}
        {!leftCollapsed && (
          <div
            className="resize-handle resize-handle--vertical"
            onMouseDown={(e) => startDrag('left', e)}
            title="Drag to resize"
          >
            <div className="resize-handle-grip" />
          </div>
        )}
        {leftCollapsed && <div className="hud-grid-spacer" aria-hidden="true" />}

        {/* Center panel */}
        <div className="hud-col" style={{ minWidth: 0 }}>{childArray[1]}</div>

        {/* Right resize handle */}
        {!rightCollapsed && (
          <div
            className="resize-handle resize-handle--vertical"
            onMouseDown={(e) => startDrag('right', e)}
            title="Drag to resize"
          >
            <div className="resize-handle-grip" />
          </div>
        )}
        {rightCollapsed && <div className="hud-grid-spacer" aria-hidden="true" />}

        {/* Right panel */}
        {!rightCollapsed && <div className="hud-col">{childArray[2]}</div>}
        {rightCollapsed && <div className="hud-grid-spacer" aria-hidden="true" />}
      </main>
    </div>
  );
}

function LiveClock() {
  const [time, setTime] = useState(new Date());
  useEffect(() => {
    const id = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <span className="mono hud-time">
      {time.toLocaleTimeString('en-US', { hour12: false })}
    </span>
  );
}
