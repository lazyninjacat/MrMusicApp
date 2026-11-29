<script lang="ts">
  // Mounted once in App: watches the running session from any screen (charts
  // included) and chimes when the current block's time is up. The "chimed" flag
  // is stored on the block so the chime plays once, even across reloads.
  import { updateSession } from '../lib/db/repo';
  import { activeSession, clock } from '../lib/practice/active.svelte';
  import { activeMs, currentBlockIndex, blockRemainingMs, isPaused } from '../lib/practice/session';
  import { chime } from '../lib/practice/chime';

  $effect(() => {
    const s = $activeSession;
    if (!s || isPaused(s)) return;
    const cur = currentBlockIndex(s);
    if (cur < 0) return;
    const block = s.blocks[cur];
    if (block.chimed || blockRemainingMs(block, activeMs(s, clock.now)) > 0) return;
    chime();
    const blocks = s.blocks.map((b, i) => (i === cur ? { ...b, chimed: true } : b));
    void updateSession(s.id, { blocks });
  });
</script>
