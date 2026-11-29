<script lang="ts">
  import { onMount } from 'svelte';
  import { prefs, savePrefs, applyPrefsToDocument, type Theme } from '../lib/prefs.svelte';
  import { requestPersistence, storageStatus, formatBytes, type StorageStatus } from '../lib/platform/persist';
  import { ACTION_LABELS, DEFAULT_KEYMAP, keyLabel, type PedalAction } from '../lib/platform/keys';
  import { exportBackup, deliverFile } from '../lib/backup/export';
  import type { BackupScope } from '../lib/backup/format';
  import { getSetting, setSetting } from '../lib/db/repo';

  let status = $state<StorageStatus | null>(null);
  let learning = $state<PedalAction | null>(null);
  let exporting = $state<BackupScope | null>(null);
  let exportMsg = $state('');
  let lastExport = $state<number | null>(null);

  async function refresh() {
    status = await storageStatus();
    lastExport = await getSetting<number | null>('lastExportAt', null);
  }
  onMount(refresh);

  async function doExport(scope: BackupScope) {
    exporting = scope;
    exportMsg = '';
    try {
      const r = await exportBackup(scope);
      const how = await deliverFile(r.blob, r.filename);
      await setSetting('lastExportAt', Date.now());
      lastExport = Date.now();
      exportMsg =
        `${how === 'shared' ? 'Shared' : 'Downloaded'} ${r.filename}: ${r.pieces} pieces` +
        (scope === 'full' ? `, ${r.mediaFiles} recording(s)` : '') +
        (r.missingMedia ? ` (${r.missingMedia} recording file(s) were missing)` : '') +
        '.';
    } catch (e) {
      exportMsg = 'Export failed: ' + (e as Error).message;
    } finally {
      exporting = null;
    }
  }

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
    <h2>Backup and moving songs between devices</h2>
    <p class="muted small">
      <strong>Library</strong> is a small file with your tunes and songs: add songs on the computer, export, then
      import on the phone (send it via Drive, Quick Share or email). <strong>Full backup</strong> also includes
      sessions, settings and recordings.
    </p>
    <div class="row">
      <button class="primary" disabled={!!exporting} onclick={() => doExport('library')}>
        {exporting === 'library' ? 'Exporting…' : 'Export library'}
      </button>
      <button disabled={!!exporting} onclick={() => doExport('full')}>
        {exporting === 'full' ? 'Exporting…' : 'Full backup'}
      </button>
      <a class="btn" href="#/import">Import…</a>
    </div>
    {#if exportMsg}<p class="small">{exportMsg}</p>{/if}
    <p class="muted small">
      {lastExport ? `Last exported ${new Date(lastExport).toLocaleString()}.` : 'Not exported yet.'}
    </p>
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
