import { liveQuery } from 'dexie';
import { db } from '../db/schema';
import type { Session } from '../db/types';

/** The session in progress, if any (latest one without an end). */
export const activeSession = liveQuery(async (): Promise<Session | null> => {
  const open = (await db.sessions.toArray()).filter((s) => !s.endedAt && !s.deletedAt);
  open.sort((a, b) => b.startedAt - a.startedAt);
  return open[0] ?? null;
});

/** A shared one-second clock for timers. */
export const clock = $state({ now: Date.now() });
if (typeof window !== 'undefined') {
  setInterval(() => (clock.now = Date.now()), 1000);
  // Catch up straight away when the app comes back to the foreground.
  document.addEventListener('visibilitychange', () => (clock.now = Date.now()));
}
