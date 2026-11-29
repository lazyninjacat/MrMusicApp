<script lang="ts">
  import { onDestroy } from 'svelte';
  import { readMedia } from '../lib/media/opfs';
  import type { Take } from '../lib/db/types';

  let { take }: { take: Take } = $props();

  let url = $state<string | null>(null);
  let missing = $state(false);
  let el: HTMLMediaElement | undefined = $state();
  let rate = $state(1);
  const RATES = [0.5, 0.75, 1];

  // The file is fixed for a take, so load it once.
  let loaded = '';
  $effect(() => {
    const file = take.file;
    if (file === loaded) return;
    loaded = file;
    void readMedia(file).then((f) => {
      if (!f) return void (missing = true);
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(f);
    });
  });
  onDestroy(() => url && URL.revokeObjectURL(url));

  function setRate(r: number) {
    rate = r;
    if (el) el.playbackRate = r;
  }

  // Chrome's WebM recordings carry no duration, so the seek bar can't work until
  // the browser has scanned to the end once. Seeking far ahead forces that.
  function fixDuration() {
    if (!el) return;
    el.playbackRate = rate;
    if (el.duration === Infinity) {
      const media = el;
      media.currentTime = 1e101;
      media.addEventListener('timeupdate', () => (media.currentTime = 0), { once: true });
    }
  }
</script>

{#if missing}
  <p class="muted small">The recording file is missing on this device. Restore it from a full backup.</p>
{:else if url}
  <div class="player stack">
    {#if take.kind === 'video'}
      <!-- svelte-ignore a11y_media_has_caption -->
      <video bind:this={el} src={url} controls playsinline preload="metadata" onloadedmetadata={fixDuration}></video>
    {:else}
      <audio bind:this={el} src={url} controls preload="metadata" onloadedmetadata={fixDuration}></audio>
    {/if}
    <div class="row rates" role="group" aria-label="Playback speed">
      <span class="muted small">Speed</span>
      {#each RATES as r (r)}
        <button class="rate" class:on={rate === r} onclick={() => setRate(r)}>{r === 1 ? '1×' : `${r}×`}</button>
      {/each}
    </div>
  </div>
{:else}
  <p class="muted small">Loading…</p>
{/if}

<style>
  audio, video { width: 100%; }
  video { max-height: 60vh; background: #000; border-radius: 10px; }
  .rates { gap: 0.4rem; align-items: center; }
  .rate { min-height: 38px; padding: 0 0.8rem; }
  .rate.on { background: var(--accent); color: var(--accent-text); border-color: var(--accent); }
  .small { font-size: 0.85rem; }
</style>
