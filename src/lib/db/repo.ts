import type { Table } from 'dexie';
import { db } from './schema';
import { deleteMedia } from '../media/opfs';
import type { BaseRecord, Instrument, Piece, Session, Take } from './types';

export const uuid = (): string => crypto.randomUUID();
export const now = (): number => Date.now();

type NewRecord<T extends BaseRecord> = Omit<T, keyof BaseRecord> & Partial<BaseRecord>;

/**
 * Records are plain JSON by design (backups and sync depend on it). Copying here
 * also strips Svelte's reactive proxies, which IndexedDB refuses to store
 * (DataCloneError) - so callers can pass $state data directly.
 */
export function plain<T>(data: T): T {
  return JSON.parse(JSON.stringify(data)) as T;
}

export function stamp<T extends BaseRecord>(data: NewRecord<T>): T {
  const t = now();
  return { ...plain(data), id: data.id ?? uuid(), createdAt: data.createdAt ?? t, updatedAt: t } as T;
}

export async function insert<T extends BaseRecord>(table: Table<T, string>, data: NewRecord<T>): Promise<T> {
  const rec = stamp<T>(data);
  await table.add(rec);
  return rec;
}

export async function patch<T extends BaseRecord>(
  table: Table<T, string>,
  id: string,
  changes: Partial<T>
): Promise<void> {
  // Dexie's UpdateSpec typing doesn't play well with generics; the runtime shape is correct.
  // JSON drops undefined values, but for Dexie `{ field: undefined }` means "remove
  // this field" - so carry explicit undefineds across.
  const copy = plain(changes) as Record<string, unknown>;
  for (const [k, v] of Object.entries(changes)) if (v === undefined) copy[k] = undefined;
  await table.update(id, { ...copy, updatedAt: now() } as never);
}

/** Soft delete: keep a tombstone so a future sync can propagate the deletion. */
export async function softDelete<T extends BaseRecord>(table: Table<T, string>, id: string): Promise<void> {
  const t = now();
  await table.update(id, { deletedAt: t, updatedAt: t } as never);
}

export const alive = <T extends BaseRecord>(r: T | undefined): r is T => !!r && !r.deletedAt;

// ---- Pieces ----

export function newPiece(partial: Partial<Piece> & { title: string }): NewRecord<Piece> {
  return {
    aliases: [],
    instruments: ['fiddle'],
    kind: 'tune',
    format: 'none',
    body: '',
    notes: '',
    tags: [],
    ...partial,
    practice: { readiness: 0, ...partial.practice },
    display: { transpose: 0, capo: 0, scrollSpeed: 1, scrollMode: 'smooth', ...partial.display }
  };
}

export const addPiece = (p: Partial<Piece> & { title: string }) => insert(db.pieces, newPiece(p));
export const updatePiece = (id: string, c: Partial<Piece>) => patch(db.pieces, id, c);
export const deletePiece = (id: string) => softDelete(db.pieces, id);

export async function updatePieceDisplay(id: string, display: Partial<Piece['display']>): Promise<void> {
  const p = await db.pieces.get(id);
  if (!p) return;
  await updatePiece(id, { display: { ...p.display, ...display } });
}

export async function listPieces(): Promise<Piece[]> {
  const all = await db.pieces.toArray();
  return all.filter((p) => !p.deletedAt).sort((a, b) => a.title.localeCompare(b.title));
}

// ---- Sessions ----

export const startSession = (instrument: Instrument, templateName?: string, blocks: Session['blocks'] = []) =>
  insert(db.sessions, { instrument, startedAt: now(), templateName, blocks, pieces: [], notes: '' });

export const updateSession = (id: string, c: Partial<Session>) => patch(db.sessions, id, c);

export async function listSessions(): Promise<Session[]> {
  const all = await db.sessions.orderBy('startedAt').reverse().toArray();
  return all.filter((s) => !s.deletedAt);
}

// ---- Takes ----

export const addTake = (t: NewRecord<Take>) => insert(db.takes, t);
export const updateTake = (id: string, c: Partial<Take>) => patch(db.takes, id, c);

/** Tombstones the record (for sync) and frees the media file straight away. */
export async function deleteTake(t: Take): Promise<void> {
  await softDelete(db.takes, t.id);
  await deleteMedia(t.file);
}

export async function listTakes(filter?: { pieceId?: string; sessionId?: string }): Promise<Take[]> {
  let all = await db.takes.orderBy('createdAt').reverse().toArray();
  all = all.filter((t) => !t.deletedAt);
  if (filter?.pieceId) all = all.filter((t) => t.pieceId === filter.pieceId);
  if (filter?.sessionId) all = all.filter((t) => t.sessionId === filter.sessionId);
  return all;
}

// ---- Settings ----

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const s = await db.settings.get(key);
  return s ? (s.value as T) : fallback;
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await db.settings.put({ key, value, updatedAt: now() });
}
