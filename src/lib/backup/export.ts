import { zip, type Zippable } from 'fflate';
import { db } from '../db/schema';
import { readMedia, opfsSupported } from '../media/opfs';
import { BACKUP_FORMAT, BACKUP_VERSION, mediaPath, type BackupData, type BackupScope } from './format';

export async function buildBackupData(scope: BackupScope): Promise<BackupData> {
  // Tombstones are included on purpose so deletions carry across devices.
  const pieces = await db.pieces.toArray();
  const data: BackupData = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    scope,
    exportedAt: Date.now(),
    app: __APP_VERSION__,
    tables: { pieces }
  };
  if (scope === 'full') {
    data.tables.sessions = await db.sessions.toArray();
    data.tables.takes = await db.takes.toArray();
    data.tables.templates = await db.templates.toArray();
    data.tables.focuses = await db.focuses.toArray();
    data.settings = await db.settings.toArray();
  }
  return data;
}

const zipAsync = (files: Zippable) =>
  new Promise<Uint8Array>((res, rej) => zip(files, (err, out) => (err ? rej(err) : res(out))));

export interface ExportResult {
  blob: Blob;
  filename: string;
  pieces: number;
  mediaFiles: number;
  missingMedia: number;
}

/**
 * Library scope: a small .zip with data.json only - easy to email or share.
 * Full scope: data.json plus every recording under media/.
 * Note: the whole zip is built in memory. Fine for audio; for lots of video a
 * streaming zip will be needed (revisit with step 5 / Drive backup).
 */
export async function exportBackup(scope: BackupScope): Promise<ExportResult> {
  const data = await buildBackupData(scope);
  const enc = new TextEncoder();
  const files: Zippable = { 'data.json': enc.encode(JSON.stringify(data)) };
  let mediaFiles = 0;
  let missingMedia = 0;
  if (scope === 'full' && opfsSupported()) {
    for (const t of data.tables.takes ?? []) {
      if (t.deletedAt) continue;
      const f = await readMedia(t.file);
      if (!f) {
        missingMedia++;
        continue;
      }
      // level 0: audio/video are already compressed.
      files[mediaPath(t.file)] = [new Uint8Array(await f.arrayBuffer()), { level: 0 }];
      mediaFiles++;
    }
  }
  const out = await zipAsync(files);
  const date = new Date().toISOString().slice(0, 10);
  return {
    blob: new Blob([out as BlobPart], { type: 'application/zip' }),
    filename: `practice-${scope === 'full' ? 'backup' : 'library'}-${date}.zip`,
    pieces: data.tables.pieces.filter((p) => !p.deletedAt).length,
    mediaFiles,
    missingMedia
  };
}

/** Share sheet on Android (send to Drive, Quick Share, email); download elsewhere. */
export async function deliverFile(blob: Blob, filename: string): Promise<'shared' | 'downloaded'> {
  const file = new File([blob], filename, { type: blob.type });
  if (navigator.canShare?.({ files: [file] }) && /Android/i.test(navigator.userAgent)) {
    try {
      await navigator.share({ files: [file], title: filename });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'shared';
      // fall through to download
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}
