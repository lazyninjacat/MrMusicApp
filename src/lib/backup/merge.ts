import type { BaseRecord } from '../db/types';

export interface MergeResult<T> {
  /** Records to write locally (new, or newer than what we have). */
  toPut: T[];
  added: number;
  updated: number;
  /** Incoming records we ignored because ours were the same age or newer. */
  unchanged: number;
  /** Of toPut, how many are deletions (tombstones) arriving from elsewhere. */
  deletions: number;
}

/**
 * Last-writer-wins merge on updatedAt. Tombstones (deletedAt) are ordinary records
 * here, so a deletion made on one device propagates to the other. Used by backup
 * import now, and by Drive sync later.
 */
export function mergeRecords<T extends BaseRecord>(local: T[], incoming: T[]): MergeResult<T> {
  const byId = new Map(local.map((r) => [r.id, r]));
  const res: MergeResult<T> = { toPut: [], added: 0, updated: 0, unchanged: 0, deletions: 0 };
  for (const inc of incoming) {
    if (!inc || typeof inc.id !== 'string') continue;
    const mine = byId.get(inc.id);
    if (!mine) {
      // A tombstone for something we never had: keep it so it can't resurrect later.
      res.toPut.push(inc);
      if (inc.deletedAt) res.deletions++;
      else res.added++;
    } else if ((inc.updatedAt ?? 0) > (mine.updatedAt ?? 0)) {
      res.toPut.push(inc);
      if (inc.deletedAt && !mine.deletedAt) res.deletions++;
      else res.updated++;
    } else {
      res.unchanged++;
    }
  }
  return res;
}
