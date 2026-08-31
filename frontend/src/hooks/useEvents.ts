// hooks/useEvents.ts — Poll events from backend + SSE-style refresh

import { useCallback, useEffect, useRef, useState } from 'react';
import type { EventStats, MatchEvent } from '../types';

const API = 'http://localhost:8000';

export function useEvents(pollIntervalMs = 3000) {
  const [events, setEvents] = useState<MatchEvent[]>([]);
  const [stats, setStats] = useState<EventStats>({ total: 0, unreviewed: 0, potential_matches: 0, archived: 0 });
  const mounted = useRef(true);

  const fetchEvents = useCallback(async () => {
    try {
      const [evRes, statsRes] = await Promise.all([
        fetch(`${API}/events?limit=100&include_archived=true`),
        fetch(`${API}/events/stats`),
      ]);
      if (!evRes.ok || !statsRes.ok) return;
      const evData = await evRes.json();
      const stData = await statsRes.json();
      if (mounted.current) {
        setEvents(evData.events ?? []);
        setStats(stData);
      }
    } catch {
      // backend not yet up — ignore
    }
  }, []);

  const markReviewed = useCallback(async (eventId: string) => {
    await fetch(`${API}/events/${eventId}/review`, { method: 'POST' });
    fetchEvents();
  }, [fetchEvents]);

  const archiveEvent = useCallback(async (eventId: string) => {
    await fetch(`${API}/events/${eventId}/archive`, { method: 'POST' });
    fetchEvents();
  }, [fetchEvents]);

  const deleteEvent = useCallback(async (eventId: string) => {
    await fetch(`${API}/events/${eventId}`, { method: 'DELETE' });
    fetchEvents();
  }, [fetchEvents]);

  const clearAllEvents = useCallback(async () => {
    await fetch(`${API}/events`, { method: 'DELETE' });
    fetchEvents();
  }, [fetchEvents]);

  useEffect(() => {
    mounted.current = true;
    fetchEvents();
    const id = setInterval(fetchEvents, pollIntervalMs);
    return () => {
      mounted.current = false;
      clearInterval(id);
    };
  }, [fetchEvents, pollIntervalMs]);

  return { events, stats, markReviewed, archiveEvent, deleteEvent, clearAllEvents, refresh: fetchEvents };
}
