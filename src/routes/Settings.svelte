<script lang="ts">
  import { onMount } from 'svelte';
  import { prefs, savePrefs, applyPrefsToDocument, type Theme } from '../lib/prefs.svelte';
  import { requestPersistence, storageStatus, formatBytes, type StorageStatus } from '../lib/platform/persist';
  import { ACTION_LABELS, DEFAULT_KEYMAP, keyLabel, type PedalAction } from '../lib/platform/keys';

  let status = $state<StorageStatus | null>(null);
  let learning = $state<PedalAction | null>(null);

  async function refresh() {
    status = await storageStatus();
  }
  onMount(refresh);

  function setTheme(t: Theme) {
    prefs.theme = t;
    savePrefs();
    applyPrefsToDocument();
  }

  function toggleLarge() {
    prefs.largeType = !prefs.largeType;
    savePrefs();
    applyPrefsToDocument();
  }

  async function askPersist() {
    await requestPersistence();
    await refresh();
  }

  // "Learn" mode: press the pedal and we record whichever key it sends.
  function onLearnKey(e: KeyboardEvent) {
    if (!learning) return;
    e.preventDefault();
    if (e.key === 'Escape') {
      learning = null;
      return;
    }
    const action = learning;
    for (const a of Object.keys(prefs.keymap) as PedalAction[]) {
      prefs.keymap[a] = prefs.keymap[a].filter((k) => k !== e.key);
    }
    prefs.keymap[action] = [...prefs.keymap[action], e.key];
    savePrefs();
    learning = null;
  }

  function removeKey(a: PedalAction, k: string) {
    prefs.keymap[a] = prefs.keymap[a].filter((x) => x !== k);
    savePrefs();
  }

  function resetKeys() {
    prefs.keymap = structuredClone(DEFAULT_KEYMAP);
    savePrefs();
  }
</script>

<svelte:window onkeydown={onLearnKey} />

<div class="page stack">
  <h1>Settings</h1>

  <section class="card stack">
    <h2>Display</h2>
    <div class="row">
      {#each ['system', 'light', 'dark'] as t (t)}
        <button class:primary={prefs.theme === t} onclick={() => setTheme(t as Theme)}>
          {t[0].toUpperCase() + t.slice(1)}
        </button>
      {/each}
    </div>
    <label class="row toggle">
      <input type="checkbox" checked={prefs.largeType} onchange={toggleLarge} />
      <span>Large type (for the music stand)</span>
    </label>
  </section>

  <section class="card stack">
    <h2>Storage</h2>
    {#if status?.supported}
      <p>
        {#if status.persisted}
          ✓ Storage is <strong>persistent</strong>. The browser won't clear your data to free space.
        {:else}
          Storage is <strong>not yet persistent</strong>. Installing the app to your home screen usually fixes
          this.
          <button onclick={askPersist}>Request again</button>
        {/if}
      </p>
      <p class="muted small">Using {formatBytes(status.usage)} of about {formatBytes(status.quota)} available.</p>
    {:else}
      <p class="muted">This browser doesn't report storage details.</p>
    {/if}
  </section>

  <section class="card stack">
    <div class="row">
      <h2 class="grow">Foot pedal and keys</h2>
      <button class="ghost small" onclick={resetKeys}>Reset</button>
    </div>
    <p class="muted small">
      Bluetooth pedals act like a keyboard. Tap <em>Add key</em>, then press the pedal.
    </p>
    {#each Object.keys(ACTION_LABELS) as a (a)}
      {@const action = a as PedalAction}
      <div class="keyrow">
        <span class="grow">{ACTION_LABELS[action]}</span>
        <div class="row">
          {#each prefs.keymap[action] ?? [] as k (k)}
            <button class="chip key" title="Remove" onclick={() => removeKey(action, k)}>{keyLabel(k)} ✕</button>
          {/each}
          <button class="small" onclick={() => (learning = action)}>
            {learning === action ? 'Press a key… (Esc to cancel)' : 'Add key'}
          </button>
        </div>
      </div>
    {/each}
  </section>

  <section class="card stack">
    <h2>Backup</h2>
    <p class="muted small">Export and import arrive in step 6.</p>
  </section>

  <p class="muted small">Version {__APP_VERSION__}</p>
</div>

<style>
  .toggle { display: flex; color: var(--text); font-size: 1rem; }
  .toggle input { width: auto; min-height: 0; }
  .keyrow { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; padding: 0.4rem 0; border-top: 1px solid var(--border); }
  .key { min-height: 32px; padding: 0.2rem 0.6rem; border: none; }
  .small { font-size: 0.85rem; }
</style>
