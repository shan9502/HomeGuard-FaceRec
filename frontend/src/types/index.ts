// types/index.ts — All TypeScript types for the [Nano] system

export type RecognitionStatus =
  | 'IDLE'
  | 'SCANNING'
  | 'FACE_DETECTED'
  | 'ANALYZING'
  | 'POTENTIAL_MATCH'
  | 'UNKNOWN'
  | 'NO_FACE';

export interface FaceResult {
  bbox: [number, number, number, number];
  detection_score: number;
  landmarks: [number, number][] | null;
  identity: string | null;
  identity_id: string | null;
  similarity: number;
  status: RecognitionStatus;
  track_id: string | null;
}

export interface RecognitionFrame {
  faces: FaceResult[];
  fps: number;
  detection_ms: number;
  recognition_ms: number;
  faiss_ms: number;
  model_name: string;
  frame_index: number;
  face_count: number;
  channel_id: string;
}

export interface WatchlistSubject {
  id: string;
  name: string;
  notes: string;
  faiss_id: number;
  reference_count: number;
  created_at: string;
  thumbnail_path: string | null;
}

export interface EvidenceFile {
  filename: string;
  path: string;
  sha256: string;
  file_type: 'image' | 'video';
  size_bytes: number;
}

export interface MatchEvent {
  event_id: string;
  timestamp: string;
  channel_id: string;
  channel_name: string;
  subject_id: string;
  subject_name: string;
  similarity: number;
  model_name: string;
  status: string;
  reviewed: boolean;
  archived: boolean;
  evidence_dir: string;
  images: EvidenceFile[];
  video: EvidenceFile | null;
  image_count: number;
}

export interface ChannelStatus {
  channel_id: string;
  name: string;
  source: string;
  width: number;
  height: number;
  enabled: boolean;
  running: boolean;
  fps: number;
  frame_count: number;
  error: string | null;
}

export interface EventStats {
  total: number;
  unreviewed: number;
  potential_matches: number;
  archived: number;
}

export type ModelMode = 'buffalo_l' | 'buffalo_s';
export type WSState = 'connecting' | 'open' | 'closed' | 'error';
export type AppView = 'monitor' | 'watchlist' | 'events' | 'settings';
