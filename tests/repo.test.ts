import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../src/lib/db/schema';
import { addPiece, updatePiece, deletePiece, listPieces, updatePieceDisplay, stamp } from '../src/lib/db/repo';
import { addTake, deleteTake, listTakes } from '../src/lib/db/repo';

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('repo helpers', () => {
  it('stamps id and timestamps on insert', async () => {
    const p = await addPiece({ title: 'The Silver Spear' });
    expect(p.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(p.createdAt).toBe(p.updatedAt);
    expect(p.practice.readiness).toBe(0);
    expect(p.display).toMatchObject({ transpose: 0, capo: 0, scrollSpeed: 1 });
  });

  it('bumps updatedAt on patch and keeps createdAt', async () => {
    const p = await addPiece({ title: 'Drowsy Maggie' });
    await new Promise((r) => setTimeout(r, 5));
    await updatePiece(p.id, { key: 'Edor' });
    const after = await db.pieces.get(p.id);
    expect(after!.key).toBe('Edor');
    expect(after!.createdAt).toBe(p.createdAt);
    expect(after!.updatedAt).toBeGreaterThan(p.updatedAt);
  });

  it('soft deletes: row kept as tombstone, hidden from lists', async () => {
    const a = await addPiece({ title: 'B tune' });
    await addPiece({ title: 'A tune' });
    await deletePiece(a.id);
    expect((await db.pieces.get(a.id))!.deletedAt).toBeTypeOf('number');
    const list = await listPieces();
    expect(list.map((p) => p.title)).toEqual(['A tune']);
  });

  it('merges display changes without losing other fields', async () => {
    const p = await addPiece({ title: 'Song', kind: 'song', display: { transpose: 2, capo: 0, scrollSpeed: 1, scrollMode: 'smooth' } });
    await updatePieceDisplay(p.id, { capo: 3 });
    const after = await db.pieces.get(p.id);
    expect(after!.display).toMatchObject({ transpose: 2, capo: 3 });
  });

  it('stamp keeps a provided id (for imports)', () => {
    const r = stamp<{ id: string; createdAt: number; updatedAt: number; x: number }>({ id: 'abc', x: 1 });
    expect(r.id).toBe('abc');
  });
});

describe('plain records', () => {
  it('stores data wrapped in a Proxy (like Svelte $state)', async () => {
    const proxied = new Proxy({ title: 'Proxied', instruments: new Proxy(['guitar'], {}) }, {});
    const p = await addPiece(proxied as never);
    expect((await db.pieces.get(p.id))!.instruments).toEqual(['guitar']);
    await updatePiece(p.id, { tags: new Proxy(['a'], {}) } as never);
    expect((await db.pieces.get(p.id))!.tags).toEqual(['a']);
  });
});

describe('takes', () => {
  it('lists newest first, filters by piece, and tombstones on delete', async () => {
    const base = { kind: 'audio' as const, mimeType: 'audio/mp4', sizeBytes: 10, durationMs: 1000, starred: false, markers: [] };
    const a = await addTake({ ...base, file: 'a.m4a', pieceId: 'p1', createdAt: 1 });
    await addTake({ ...base, file: 'b.m4a', createdAt: 2 });
    expect((await listTakes()).map((t) => t.file)).toEqual(['b.m4a', 'a.m4a']);
    expect((await listTakes({ pieceId: 'p1' })).map((t) => t.file)).toEqual(['a.m4a']);
    await deleteTake(a); // no OPFS in tests: the file delete is a no-op
    expect((await listTakes()).map((t) => t.file)).toEqual(['b.m4a']);
    expect((await db.takes.get(a.id))?.deletedAt).toBeTruthy();
  });
});
