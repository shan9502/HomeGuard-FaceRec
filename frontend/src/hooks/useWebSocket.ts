// hooks/useWebSocket.ts — WebSocket connection to backend recognition API

import { useCallback, useEffect, useRef, useState } from 'react';
import type { RecognitionFrame } from '../types';

export type WSState = 'connecting' | 'open' | 'closed' | 'error';

interface UseWebSocketOptions {
  url: string;
  onFrame?: (frame: RecognitionFrame) => void;
  onStateChange?: (state: WSState) => void;
  enabled?: boolean;
}

export function useWebSocket({ url, onFrame, onStateChange, enabled = true }: UseWebSocketOptions) {
  const wsRef = useRef<WebSocket | null>(null);
  const frameInFlightRef = useRef(false);
  const sentAtRef = useRef<number | null>(null);
  const [state, setState] = useState<WSState>('closed');
  const [frameInFlight, setFrameInFlight] = useState(false);
  const [roundTripMs, setRoundTripMs] = useState<number | null>(null);
  const [lastResponseAt, setLastResponseAt] = useState<number | null>(null);
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const updateState = useCallback(
    (s: WSState) => {
      setState(s);
      onStateChange?.(s);
    },
    [onStateChange]
  );

  const connect = useCallback(() => {
    if (!enabled || !mountedRef.current) return;
    if (wsRef.current?.readyState === WebSocket.OPEN) return;

    updateState('connecting');
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    wsRef.current = ws;

    ws.onopen = () => {
      if (!mountedRef.current) return;
      frameInFlightRef.current = false;
      setFrameInFlight(false);
      updateState('open');
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
    };

    ws.onmessage = (event) => {
      if (!mountedRef.current || wsRef.current !== ws) return;
      if (sentAtRef.current !== null) {
        setRoundTripMs(Math.round(performance.now() - sentAtRef.current));
      }
      sentAtRef.current = null;
      frameInFlightRef.current = false;
      setFrameInFlight(false);
      setLastResponseAt(Date.now());
      try {
        const data = JSON.parse(event.data) as RecognitionFrame;
        onFrame?.(data);
      } catch {
        // ignore parse errors
      }
    };

    ws.onerror = () => {
      if (!mountedRef.current || wsRef.current !== ws) return;
      updateState('error');
    };

    ws.onclose = () => {
      if (!mountedRef.current || wsRef.current !== ws) return;
      frameInFlightRef.current = false;
      sentAtRef.current = null;
      setFrameInFlight(false);
      updateState('closed');
      wsRef.current = null;
      // Auto-reconnect after 2 seconds
      reconnectTimer.current = setTimeout(connect, 2000);
    };
  }, [url, enabled, updateState, onFrame]);

  const sendFrame = useCallback((blob: Blob): boolean => {
    const ws = wsRef.current;
    // Keep exactly one request in flight.
    if (!ws || ws.readyState !== WebSocket.OPEN || frameInFlightRef.current) return false;
    frameInFlightRef.current = true;
    setFrameInFlight(true);
    sentAtRef.current = performance.now();
    // Send JPEG blob as binary
    blob.arrayBuffer()
      .then((buf) => {
        if (wsRef.current === ws && ws.readyState === WebSocket.OPEN) {
          ws.send(buf);
          return;
        }
        throw new Error('WebSocket closed before the frame could be sent');
      })
      .catch(() => {
        if (wsRef.current === ws) {
          frameInFlightRef.current = false;
          sentAtRef.current = null;
          setFrameInFlight(false);
        }
      });
    return true;
  }, []);

  const disconnect = useCallback(() => {
    if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
    const ws = wsRef.current;
    wsRef.current = null;
    ws?.close();
    updateState('closed');
  }, [updateState]);

  useEffect(() => {
    mountedRef.current = true;
    if (enabled) connect();
    return () => {
      mountedRef.current = false;
      disconnect();
    };
  }, [enabled, connect, disconnect]);

  return { state, sendFrame, connect, disconnect, frameInFlight, roundTripMs, lastResponseAt };
}
