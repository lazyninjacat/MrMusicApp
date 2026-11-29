import Dexie, { type Table } from 'dexie';
import type { Focus, Piece, Session, Setting, Take, Template } from './types';

export class PracticeDB extends Dexie {
  pieces!: Table<Piece, string>;
  sessions!: Table<Session, string>;
  takes!: Table<Take, string>;
  templates!: Table<Template, string>;
  focuses!: Table<Focus, string>;
  settings!: Table<Setting, string>;

  constructor(name = 'practice') {
    super(name);
    // Only indexed fields are listed; everything else is stored as-is.
    this.version(1).stores({
      pieces: 'id, title, kind, *instruments, tuneType, key, updatedAt, deletedAt',
      sessions: 'id, instrument, startedAt, updatedAt',
      takes: 'id, pieceId, sessionId, createdAt, starred, updatedAt',
      templates: 'id, name, updatedAt',
      focuses: 'id, instrument, startedAt, updatedAt',
      settings: 'key'
    });
  }
}

export const db = new PracticeDB();

export const SYNCED_TABLES = ['pieces', 'sessions', 'takes', 'templates', 'focuses'] as const;
export type SyncedTable = (typeof SYNCED_TABLES)[number];
