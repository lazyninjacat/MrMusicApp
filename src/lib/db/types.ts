// Every stored record carries these fields so multi-device sync can be added later
// (last-writer-wins on updatedAt, tombstones via deletedAt) without a rewrite.
export interface BaseRecord {
  id: string;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
}

// Open union: piano (or anything else) can be added without a schema migration.
export type Instrument = 'fiddle' | 'guitar' | 'piano' | (string & {});
export const INSTRUMENTS: Instrument[] = ['fiddle', 'guitar'];

export type PieceKind = 'tune' | 'song';
export type BodyFormat = 'abc' | 'chordpro' | 'none';

export const TUNE_TYPES = [
  'reel', 'jig', 'slip jig', 'hornpipe', 'polka', 'slide', 'waltz',
  'strathspey', 'march', 'mazurka', 'barndance', 'three-two', 'air', 'other'
] as const;

/** 1 Learning, 2 Can play along, 3 At session tempo, 4 Can start it from the name. */
export type Readiness = 0 | 1 | 2 | 3 | 4;
export const READINESS_LABELS: Record<Readiness, string> = {
  0: 'Not started',
  1: 'Learning',
  2: 'Can play along',
  3: 'At session tempo',
  4: 'Can start it'
};

export interface PracticeState {
  readiness: Readiness;
  cleanBpm?: number;
  targetBpm?: number;
  lastPractised?: number;
  nextDue?: number;
}

export type ScrollMode = 'smooth' | 'parts';

export interface DisplayState {
  transpose: number;
  capo: number;
  /** Multiplier applied to the computed auto-scroll speed (1 = as computed). */
  scrollSpeed: number;
  scrollMode: ScrollMode;
  /** Estimated length in seconds for one play-through; used to time auto-scroll. */
  durationSec?: number;
}

export interface Piece extends BaseRecord {
  title: string;
  aliases: string[];
  instruments: Instrument[];
  kind: PieceKind;
  tuneType?: string;
  key?: string;
  /** Tempo in BPM, used for auto-scroll timing and as the practice reference. */
  bpm?: number;
  format: BodyFormat;
  body: string;
  source?: { kind: 'thesession' | 'pasted' | 'photo' | 'ear' | 'other'; url?: string };
  notes: string;
  tags: string[];
  practice: PracticeState;
  display: DisplayState;
}

/**
 * Block boundaries are offsets in *active* session time (ms, pauses excluded),
 * not wall-clock times, so pausing the session pauses the block countdown too.
 */
export interface SessionBlock {
  name: string;
  plannedMin: number;
  /** What the block is for, shown as a hint (e.g. "with a drone"). */
  hint?: string;
  startMs?: number;
  endMs?: number;
  /** Set once the "time's up" chime has played, so a reload doesn't repeat it. */
  chimed?: boolean;
}

export interface PiecePractised {
  pieceId: string;
  /** 1 (rough) to 5 (clean). */
  rating?: number;
  at: number;
}

export interface Session extends BaseRecord {
  instrument: Instrument;
  startedAt: number;
  endedAt?: number;
  templateName?: string;
  blocks: SessionBlock[];
  pieces: PiecePractised[];
  notes: string;
  /** Wall-clock time the current pause began (absent when running). */
  pausedAt?: number;
  /** Total paused time so far, in ms. */
  pausedMs?: number;
}

export interface Marker {
  atMs: number;
  note: string;
}

export interface Take extends BaseRecord {
  pieceId?: string;
  sessionId?: string;
  instrument?: Instrument;
  kind: 'audio' | 'video';
  mimeType: string;
  /** File name inside the OPFS "takes" directory. */
  file: string;
  sizeBytes: number;
  durationMs: number;
  starred: boolean;
  rating?: number;
  markers: Marker[];
  /** Diagnostics: whether Chrome actually turned audio processing off. */
  processingOff?: boolean;
}

export interface Template extends BaseRecord {
  name: string;
  instrument?: Instrument;
  blocks: { name: string; minutes: number }[];
}

export interface Focus extends BaseRecord {
  instrument: Instrument;
  name: string;
  startedAt: number;
  endedAt?: number;
}

/** Key-value settings stored in the DB so they're included in backups. */
export interface Setting {
  key: string;
  value: unknown;
  updatedAt: number;
}
