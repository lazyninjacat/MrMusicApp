import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../src/lib/db/schema';
import { addPiece, deletePiece, listPieces, startSession } from '../src/lib/db/repo';
import { mergeRecords } from '../src/lib/backup/merge';
import { exportBackup, buildBackupData } from '../src/lib/backup/export';
import { readBackupFile, planImport, applyImport } from '../src/lib/backup/import';
import { parseDelimited, rowsToCandidates } from '../src/lib/backup/csv';

// __APP_VERSION__ is injected by Vite at build time.
(globalThis as Record<string, unknown>).__APP_VERSION__ = 'test';

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

const rec = (id: string, updatedAt: number, extra: object = {}) => ({ id, createdAt: 1, updatedAt, ...extra });

describe('mergeRecords', () => {
  it('adds new, updates newer, ignores older', () => {
    const local = [rec('a', 10), rec('b', 10)];
    const incoming = [rec('a', 20), rec('b', 5), rec('c', 1)];
    const r = mergeRecords(local, incoming);
    expect(r.toPut.map((x) => x.id).sort()).toEqual(['a', 'c']);
    expect(r).toMatchObject({ added: 1, updated: 1, unchanged: 1, deletions: 0 });
  });
  it('propagates deletions and keeps unknown tombstones', () => {
    const r = mergeRecords([rec('a', 10)], [rec('a', 20, { deletedAt: 20 }), rec('z', 5, { deletedAt: 5 })]);
    expect(r.deletions).toBe(2);
    expect(r.toPut).toHaveLength(2);
  });
  it('local edit newer than a remote delete wins', () => {
    const r = mergeRecords([rec('a', 30)], [rec('a', 20, { deletedAt: 20 })]);
    expect(r.toPut).toHaveLength(0);
  });
});

describe('backup round trip', () => {
  it('library export -> import into an empty device', async () => {
    await addPiece({ title: 'Song A', kind: 'song', body: '[G]la', format: 'chordpro' });
    const gone = await addPiece({ title: 'Deleted one' });
    await deletePiece(gone.id);
    await startSession('fiddle');

    const out = await exportBackup('library');
    expect(out.filename).toMatch(/^practice-library-\d{4}-\d{2}-\d{2}\.zip$/);
    expect(out.pieces).toBe(1);

    // "Other device": wipe and import.
    await Promise.all(db.tables.map((t) => t.clear()));
    const file = new File([await out.blob.arrayBuffer()], out.filename);
    const parsed = await readBackupFile(file);
    expect(parsed.data.scope).toBe('library');
    expect(parsed.data.tables.sessions).toBeUndefined();

    const plan = await planImport(parsed);
    expect(plan.merges.pieces).toMatchObject({ added: 1, deletions: 1 });
    await applyImport(plan, 'merge');
    expect((await listPieces()).map((p) => p.title)).toEqual(['Song A']);
    expect(await db.pieces.count()).toBe(2); // tombstone kept
  });

  it('merge keeps the newer edit on each side', async () => {
    const p = await addPiece({ title: 'Original' });
    const data = await buildBackupData('library');
    // Local edit happens after the export was made.
    await new Promise((r) => setTimeout(r, 5));
    await db.pieces.update(p.id, { title: 'Edited here', updatedAt: Date.now() });
    const file = new File([JSON.stringify(data)], 'b.json');
    const plan = await planImport(await readBackupFile(file));
    expect(plan.merges.pieces?.unchanged).toBe(1);
    await applyImport(plan, 'merge');
    expect((await db.pieces.get(p.id))!.title).toBe('Edited here');
  });

  it('library replace does not touch sessions', async () => {
    await addPiece({ title: 'From file' });
    const data = await buildBackupData('library');
    await Promise.all(db.tables.map((t) => t.clear()));
    await addPiece({ title: 'Local only' });
    await startSession('guitar');
    const plan = await planImport(await readBackupFile(new File([JSON.stringify(data)], 'b.json')));
    await applyImport(plan, 'replace');
    expect((await listPieces()).map((p) => p.title)).toEqual(['From file']);
    expect(await db.sessions.count()).toBe(1);
  });

  it('rejects files that are not backups', async () => {
    await expect(readBackupFile(new File(['{"hello":1}'], 'x.json'))).rejects.toThrow(/not a Practice backup/);
  });
});

describe('CSV import', () => {
  it('parses quoted multi-line cells and escaped quotes', () => {
    const rows = parseDelimited('Title,Chart\n"Song, One","G   C\nWords ""here"""\nSong Two,plain\n');
    expect(rows).toEqual([
      ['Title', 'Chart'],
      ['Song, One', 'G   C\nWords "here"'],
      ['Song Two', 'plain']
    ]);
  });

  it('detects tab-separated paste from a spreadsheet', () => {
    const rows = parseDelimited('Title\tKey\nA song\tG\n');
    expect(rows).toEqual([['Title', 'Key'], ['A song', 'G']]);
  });

  it('turns rows into songs, converting chords over lyrics', () => {
    const csv = `Title,Artist,Key,Capo,Chart
Road Song,Someone,D,2,"D          G
Walking down the road"
Second,,G,,"{title: Second}
[G]Hello"
Lyrics only,,,,"Just words
More words"`;
    const { candidates, problem } = rowsToCandidates(parseDelimited(csv), []);
    expect(problem).toBeUndefined();
    expect(candidates).toHaveLength(3);
    const [a, b, c] = candidates;
    expect(a.sourceFormat).toBe('chords-over-words');
    expect(a.piece.format).toBe('chordpro');
    expect(a.piece.body).toContain('{title: Road Song}');
    expect(a.piece.body).toContain('{artist: Someone}');
    expect(a.piece.body).toMatch(/\[D\]Walking/);
    expect(a.piece.display.capo).toBe(2);
    expect(a.piece.body).toContain('{capo: 2}');
    expect(a.piece.instruments).toEqual(['guitar']);
    expect(b.piece.body.match(/\{title:/g)).toHaveLength(1);
    expect(c.piece.format).toBe('chordpro');
  });

  it('flags duplicates against the library and within the file', () => {
    const rows = parseDelimited('Title\nThe Silver Spear\nsilver spear\nNew one');
    const { candidates } = rowsToCandidates(rows, [{ id: 'p1', title: 'Silver Spear' }]);
    expect(candidates.map((c) => c.duplicateOf)).toEqual(['p1', 'p1', undefined]);
  });

  it('explains a missing header', () => {
    const { problem } = rowsToCandidates(parseDelimited('foo,bar\n1,2'), []);
    expect(problem).toMatch(/title/);
  });
});

describe('import with reactive (proxied) plan', () => {
  // Mimics Svelte $state: every nested object/array is wrapped in a Proxy.
  const deepProxy = <T>(v: T): T => {
    if (v === null || typeof v !== 'object' || v instanceof Map || ArrayBuffer.isView(v)) return v;
    for (const k of Object.keys(v as object)) (v as Record<string, unknown>)[k] = deepProxy((v as Record<string, unknown>)[k]);
    return new Proxy(v as object, {}) as T;
  };

  it('merge and replace both succeed', async () => {
    await addPiece({ title: 'Song A', tags: ['x'] });
    const data = await buildBackupData('full');
    await Promise.all(db.tables.map((t) => t.clear()));
    for (const mode of ['merge', 'replace'] as const) {
      const plan = deepProxy(await planImport(await readBackupFile(new File([JSON.stringify(data)], 'b.json'))));
      await expect(applyImport(plan, mode)).resolves.toMatchObject({ pieces: 1 });
    }
    expect((await listPieces()).map((p) => p.title)).toEqual(['Song A']);
  });
});
