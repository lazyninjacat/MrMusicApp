import { unzip } from 'fflate';
import type { Table } from 'dexie';
import { db } from '../db/schema';
import { plain } from '../db/repo';
import type { BaseRecord, Setting } from '../db/types';
import { writeMedia, readMedia, opfsSupported } from '../media/opfs';
import { isBackupData, mediaPath, type BackupData, type BackupTables } from './format';
import { mergeRecords, type MergeResult } from './merge';

export interface ParsedBackup {
  data: BackupData;
  /** Media bytes keyed by OPFS file name. */
  media: Map<string, Uint8Array>;
}

const unzipAsync = (buf: Uint8Array) =>
  new Promise<Record<string, Uint8Array>>((res, rej) => unzip(buf, (err, out) => (err ? rej(err) : res(out))));

export async function readBackupFile(file: File): Promise<ParsedBackup> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b; // "PK"
  let json: unknown;
  const media = new Map<string, Uint8Array>();
  if (isZip) {
    const files = await unzipAsync(bytes);
    const dataFile = files['data.json'];
    if (!dataFile) throw new Error('This zip has no data.json, so it is not a Practice backup.');
    json = JSON.parse(new TextDecoder().decode(dataFile));
    for (const [path, content] of Object.entries(files)) {
      if (path.startsWith('media/') && content.length) media.set(path.slice('media/'.length), content);
    }
  } else {
    json = JSON.parse(new TextDecoder().decode(bytes));
  }
  if (!isBackupData(json)) throw new Error('This file is not a Practice backup.');
  if (json.version > 1) throw new Error('This backup was made by a newer version of the app. Update the app first.');
  return { data: json, media };
}

type TableName = keyof BackupTables;
const TABLE_NAMES: TableName[] = ['pieces', 'sessions', 'takes', 'templates', 'focuses'];

export type ImportPlan = {
  backup: ParsedBackup;
  merges: Partial<Record<TableName, MergeResult<BaseRecord>>>;
  settingsToPut: Setting[];
};

const table = (name: TableName) => db[name] as unknown as Table<BaseRecord, string>;

/** Work out what a merge would change, without writing anything (for the preview). */
export async function planImport(backup: ParsedBackup): Promise<ImportPlan> {
  const merges: ImportPlan['merges'] = {};
  for (const name of TABLE_NAMES) {
    const incoming = backup.data.tables[name] as BaseRecord[] | undefined;
    if (!incoming) continue;
    merges[name] = mergeRecords(await table(name).toArray(), incoming);
  }
  const settingsToPut: Setting[] = [];
  for (const s of backup.data.settings ?? []) {
    const mine = await db.settings.get(s.key);
    if (!mine || s.updatedAt > mine.updatedAt) settingsToPut.push(s);
  }
  return { backup, merges, settingsToPut };
}

export interface ImportOutcome {
  pieces: number;
  records: number;
  mediaWritten: number;
}

/**
 * merge: keep the newer copy of each record (safe default).
 * replace: make the tables in the backup match it exactly. Only the tables the
 * backup contains are replaced, so a library-only file never touches sessions or takes.
 */
export async function applyImport(plan: ImportPlan, mode: 'merge' | 'replace'): Promise<ImportOutcome> {
  const { backup } = plan;
  const tables = TABLE_NAMES.filter((n) => backup.data.tables[n]);
  let records = 0;
  let pieces = 0;
  await db.transaction('rw', [...tables.map(table), db.settings], async () => {
    for (const name of tables) {
      // plain(): the plan may have been held in Svelte $state, whose proxies
      // IndexedDB can't clone.
      const rows = plain(
        mode === 'replace'
          ? (backup.data.tables[name] as BaseRecord[])
          : (plan.merges[name]?.toPut ?? [])
      );
      if (mode === 'replace') await table(name).clear();
      await table(name).bulkPut(rows);
      records += rows.length;
      if (name === 'pieces') pieces = rows.filter((r) => !r.deletedAt).length;
    }
    const settings = plain(mode === 'replace' ? backup.data.settings ?? [] : plan.settingsToPut);
    if (settings.length) await db.settings.bulkPut(settings);
  });

  // Media: write any file the backup carries that we don't already have.
  let mediaWritten = 0;
  if (opfsSupported()) {
    for (const [name, bytes] of backup.media) {
      if (await readMedia(name)) continue;
      await writeMedia(name, bytes);
      mediaWritten++;
    }
  }
  return { pieces, records, mediaWritten };
}

export { mediaPath };
