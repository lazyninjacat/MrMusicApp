// Pure session-time logic. Everything is computed from the stored session plus
// "now", so the timer survives reloads, app switches and the screen turning off.
import type { Session, SessionBlock } from '../db/types';

/** Active (unpaused) time since the session started, in ms. */
export function activeMs(s: Pick<Session, 'startedAt' | 'endedAt' | 'pausedAt' | 'pausedMs'>, now: number): number {
  const end = s.endedAt ?? now;
  const pausedNow = s.pausedAt ? Math.max(0, end - s.pausedAt) : 0;
  return Math.max(0, end - s.startedAt - (s.pausedMs ?? 0) - pausedNow);
}

export const isPaused = (s: Pick<Session, 'pausedAt'>) => s.pausedAt != null;

/** Index of the block in progress, or -1 for free play / all blocks done. */
export function currentBlockIndex(s: Pick<Session, 'blocks'>): number {
  return s.blocks.findIndex((b) => b.startMs != null && b.endMs == null);
}

export function blockElapsedMs(b: SessionBlock, active: number): number {
  if (b.startMs == null) return 0;
  return Math.max(0, (b.endMs ?? active) - b.startMs);
}

/** Positive while time remains, negative once into overtime. */
export function blockRemainingMs(b: SessionBlock, active: number): number {
  return b.plannedMin * 60_000 - blockElapsedMs(b, active);
}

/** Blocks with the first one started at time zero. */
export function initialBlocks(blocks: { name: string; minutes: number; hint?: string }[]): SessionBlock[] {
  return blocks.map((b, i) => ({
    name: b.name,
    plannedMin: b.minutes,
    hint: b.hint,
    ...(i === 0 ? { startMs: 0 } : {})
  }));
}

/**
 * Move to block `to` (default: the next one): end the current block now and
 * start the target. Blocks can be revisited; a revisited block's earlier time is
 * kept by shifting its start back.
 */
export function goToBlock(s: Pick<Session, 'blocks'>, active: number, to?: number): SessionBlock[] {
  const blocks = s.blocks.map((b) => ({ ...b }));
  const cur = currentBlockIndex(s);
  const target = to ?? cur + 1;
  if (cur >= 0) blocks[cur].endMs = active;
  if (target >= 0 && target < blocks.length && target !== cur) {
    const t = blocks[target];
    const already = t.startMs != null && t.endMs != null ? t.endMs - t.startMs : 0;
    t.startMs = active - already;
    delete t.endMs;
  } else if (target === cur && cur >= 0) {
    // Tapping the current block does nothing.
    delete blocks[cur].endMs;
  }
  return blocks;
}

export function pausePatch(s: Session, now: number): Partial<Session> {
  return s.pausedAt ? {} : { pausedAt: now };
}

export function resumePatch(s: Session, now: number): Partial<Session> {
  if (!s.pausedAt) return {};
  return { pausedAt: undefined, pausedMs: (s.pausedMs ?? 0) + (now - s.pausedAt) };
}

/** Close any open pause and block, and stamp the end. */
export function endPatch(s: Session, now: number): Partial<Session> {
  const resumed = { ...s, ...resumePatch(s, now) };
  const active = activeMs({ ...resumed, endedAt: undefined }, now);
  const blocks = resumed.blocks.map((b) => (b.startMs != null && b.endMs == null ? { ...b, endMs: active } : b));
  return { endedAt: now, pausedAt: undefined, pausedMs: resumed.pausedMs, blocks };
}

export function formatClock(ms: number): string {
  const neg = ms < 0;
  const total = Math.floor(Math.abs(ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const body = h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
  return (neg ? '+' : '') + body;
}

/** "1 h 5 min", "25 min", "40 s" for history lists. */
export function formatSpan(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 1) return `${Math.round(ms / 1000)} s`;
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${min % 60} min`;
}
