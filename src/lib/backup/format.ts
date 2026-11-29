import type { Focus, Piece, Session, Setting, Take, Template } from '../db/types';

export const BACKUP_FORMAT = 'practice-backup';
export const BACKUP_VERSION = 1;

export type BackupScope = 'library' | 'full';

export interface BackupTables {
  pieces: Piece[];
  sessions?: Session[];
  takes?: Take[];
  templates?: Template[];
  focuses?: Focus[];
}

/** Contents of data.json inside the backup zip (or a bare .json export). */
export interface BackupData {
  format: typeof BACKUP_FORMAT;
  version: number;
  scope: BackupScope;
  exportedAt: number;
  app: string;
  tables: BackupTables;
  settings?: Setting[];
}

export function isBackupData(x: unknown): x is BackupData {
  const d = x as BackupData;
  return !!d && d.format === BACKUP_FORMAT && typeof d.version === 'number' && !!d.tables && Array.isArray(d.tables.pieces);
}

/** Media files sit in the zip at media/<file name as stored in OPFS>. */
export const mediaPath = (file: string) => `media/${file}`;
