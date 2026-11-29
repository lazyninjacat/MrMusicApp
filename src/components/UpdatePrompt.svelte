<script lang="ts">
  import { useRegisterSW } from 'virtual:pwa-register/svelte';

  // 'prompt' mode: a new version waits until the user taps Reload, so the app never
  // swaps code underneath an active practice session or recording.
  const { needRefresh, offlineReady, updateServiceWorker } = useRegisterSW();

  // The offline notice is informational, so it clears itself.
  $effect(() => {
    if (!$offlineReady) return;
    const t = setTimeout(() => offlineReady.set(false), 4000);
    return () => clearTimeout(t);
  });
</script>

{#if $needRefresh}
  <div class="toast" role="status">
    <span>A new version is ready.</span>
    <button class="primary" onclick={() => updateServiceWorker(true)}>Reload</button>
    <button class="ghost" onclick={() => needRefresh.set(false)}>Later</button>
  </div>
{:else if $offlineReady}
  <div class="toast" role="status">
    <span>Ready to work offline.</span>
    <button class="ghost" onclick={() => offlineReady.set(false)}>OK</button>
  </div>
{/if}

<style>
  .toast {
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    bottom: calc(var(--nav-h) + 12px + env(safe-area-inset-bottom));
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 0.5rem 0.75rem;
    display: flex;
    gap: 0.5rem;
    align-items: center;
    box-shadow: 0 6px 24px rgb(0 0 0 / 0.2);
    z-index: 50;
    max-width: calc(100vw - 32px);
  }
</style>
