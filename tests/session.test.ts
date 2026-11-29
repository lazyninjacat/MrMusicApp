import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../src/lib/db/schema';
import { startSession, updateSession } from '../src/lib/db/repo';
import {
  activeMs, currentBlockIndex, blockRemainingMs, initialBlocks, goToBlock,
  pausePatch, resumePatch, endPatch, formatClock, formatSpan
} from '../src/lib/practice/session';
import type { Session } from '../src/lib/db/types';

const MIN = 60_000;
const base = (o: Partial<Session> = {}): Session => ({
  id: 's', createdAt: 0, updatedAt: 0, instrument: 'fiddle', startedAt: 1_000_000,
  blocks: [], pieces: [], notes: '', ...o
});

describe('active time', () => {
  it('excludes past and current pauses', () => {
    const s = base({ pausedMs: 2 * MIN });
    expect(activeMs(s, 1_000_000 + 10 * MIN)).toBe(8 * MIN);
    const paused = base({ pausedMs: 2 * MIN, pausedAt: 1_000_000 + 9 * MIN });
    expect(activeMs(paused, 1_000_000 + 10 * MIN)).toBe(7 * MIN); // 10 - 2 earlier - 1 now
  });
  it('pause then resume accumulates paused time', () => {
    let s = base();
    s = { ...s, ...pausePatch(s, s.startedAt + 5 * MIN) };
    s = { ...s, ...resumePatch(s, s.startedAt + 8 * MIN) };
    expect(s.pausedAt).toBeUndefined();
    expect(s.pausedMs).toBe(3 * MIN);
    expect(activeMs(s, s.startedAt + 10 * MIN)).toBe(7 * MIN);
  });
});

describe('blocks', () => {
  const tpl = [{ name: 'Warm-up', minutes: 5 }, { name: 'Technique', minutes: 10 }, { name: 'Review', minutes: 5 }];

  it('starts the first block at zero', () => {
    const s = base({ blocks: initialBlocks(tpl) });
    expect(currentBlockIndex(s)).toBe(0);
    expect(blockRemainingMs(s.blocks[0], 2 * MIN)).toBe(3 * MIN);
    expect(blockRemainingMs(s.blocks[0], 7 * MIN)).toBe(-2 * MIN); // overtime
  });

  it('next block ends the current one at the current active time', () => {
    const s = base({ blocks: initialBlocks(tpl) });
    const blocks = goToBlock(s, 6 * MIN);
    expect(blocks[0]).toMatchObject({ startMs: 0, endMs: 6 * MIN });
    expect(blocks[1]).toMatchObject({ startMs: 6 * MIN });
    expect(currentBlockIndex({ blocks })).toBe(1);
  });

  it('jumping back to a block keeps the time already spent in it', () => {
    let blocks = goToBlock(base({ blocks: initialBlocks(tpl) }), 4 * MIN); // warm-up 4 min
    blocks = goToBlock({ blocks }, 10 * MIN, 0); // back to warm-up
    expect(currentBlockIndex({ blocks })).toBe(0);
    expect(blockRemainingMs(blocks[0], 10 * MIN)).toBe(1 * MIN); // 4 min already done
    expect(blocks[1].endMs).toBe(10 * MIN);
  });

  it('after the last block, no block is current', () => {
    let blocks = initialBlocks(tpl);
    for (const t of [5, 15, 20]) blocks = goToBlock({ blocks }, t * MIN);
    expect(currentBlockIndex({ blocks })).toBe(-1);
  });

  it('ending closes the open block and any pause', () => {
    const s = base({ blocks: initialBlocks(tpl), pausedAt: 1_000_000 + 4 * MIN });
    const p = endPatch(s, 1_000_000 + 6 * MIN);
    expect(p.endedAt).toBe(1_000_000 + 6 * MIN);
    expect(p.pausedMs).toBe(2 * MIN);
    expect(p.blocks![0].endMs).toBe(4 * MIN);
  });
});

describe('formatting', () => {
  it('clock and span', () => {
    expect(formatClock(65_000)).toBe('1:05');
    expect(formatClock(-30_000)).toBe('+0:30');
    expect(formatClock(3_725_000)).toBe('1:02:05');
    expect(formatSpan(25 * MIN)).toBe('25 min');
    expect(formatSpan(65 * MIN)).toBe('1 h 5 min');
  });
});

describe('stored session', () => {
  beforeEach(async () => { await db.sessions.clear(); });
  it('resume actually removes pausedAt in the database', async () => {
    const s = await startSession('fiddle');
    await updateSession(s.id, { pausedAt: 123 });
    expect((await db.sessions.get(s.id))!.pausedAt).toBe(123);
    await updateSession(s.id, { pausedAt: undefined, pausedMs: 5 });
    const after = await db.sessions.get(s.id);
    expect(after!.pausedAt).toBeUndefined();
    expect(after!.pausedMs).toBe(5);
  });
});
