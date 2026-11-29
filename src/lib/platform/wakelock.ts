// Screen Wake Lock with reference counting, so overlapping users (chart view +
// recording) don't release each other's lock. Re-acquired when the tab becomes visible.
let sentinel: WakeLockSentinel | null = null;
let holders = 0;

async function acquire() {
  if (!('wakeLock' in navigator) || sentinel || document.visibilityState !== 'visible') return;
  try {
    sentinel = await navigator.wakeLock.request('screen');
    sentinel.addEventListener('release', () => (sentinel = null));
  } catch {
    // Denied (e.g. battery saver) - not fatal.
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (holders > 0 && document.visibilityState === 'visible') void acquire();
  });
}

/** Hold the screen awake; call the returned function to let go. */
export function holdWakeLock(): () => void {
  holders++;
  void acquire();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holders = Math.max(0, holders - 1);
    if (holders === 0 && sentinel) {
      void sentinel.release();
      sentinel = null;
    }
  };
}
