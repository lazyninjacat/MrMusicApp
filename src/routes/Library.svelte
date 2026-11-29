<script lang="ts">
  import { liveQuery } from 'dexie';
  import { listPieces } from '../lib/db/repo';
  import { READINESS_LABELS, INSTRUMENTS, type Piece, type Readiness } from '../lib/db/types';
  import QuickAdd from '../components/QuickAdd.svelte';

  const pieces = liveQuery(() => listPieces());

  // Filters are remembered for this visit only (sessionStorage), so returning from a
  // piece lands you back on the same filtered list.
  const saved = (() => {
    try {
      return JSON.parse(sessionStorage.getItem('library.filters') ?? '{}');
    } catch {
      return {};
    }
  })();
  let q = $state<string>(saved.q ?? '');
  let instrument = $state<string>(saved.instrument ?? '');
  let kind = $state<string>(saved.kind ?? '');
  let tuneType = $state<string>(saved.tuneType ?? '');
  let key = $state<string>(saved.key ?? '');
  let readiness = $state<string>(saved.readiness ?? '');
  let showFilters = $state(false);
  let quickOpen = $state(false);

  $effect(() => {
    try {
      sessionStorage.setItem('library.filters', JSON.stringify({ q, instrument, kind, tuneType, key, readiness }));
    } catch {
      /* ignore */
    }
  });

  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/^the\s+/, '');

  function matches(p: Piece): boolean {
    if (instrument && !p.instruments.includes(instrument)) return false;
    if (kind && p.kind !== kind) return false;
    if (tuneType && p.tuneType !== tuneType) return false;
    if (key && p.key !== key) return false;
    if (readiness !== '' && String(p.practice.readiness) !== readiness) return false;
    if (q) {
      const needle = norm(q);
      const hay = [p.title, ...p.aliases, ...p.tags, p.notes].map(norm).join(' ');
      if (!hay.includes(needle)) return false;
    }
    return true;
  }

  let all = $derived($pieces ?? []);
  let filtered = $derived(all.filter(matches));
  let types = $derived([...new Set(all.map((p) => p.tuneType).filter(Boolean))].sort() as string[]);
  let keys = $derived([...new Set(all.map((p) => p.key).filter(Boolean))].sort() as string[]);
  let activeCount = $derived([instrument, kind, tuneType, key, readiness].filter((v) => v !== '').length);

  function clearFilters() {
    instrument = kind = tuneType = key = readiness = '';
  }
</script>

<div class="page stack">
  <div class="row">
    <h1 class="grow">Library</h1>
    <a class="btn" href="#/add">Add</a>
    <button class="primary" onclick={() => (quickOpen = true)}>+ Quick add</button>
  </div>

  <div class="row">
    <input class="grow" type="search" placeholder="Search titles, aliases, tags…" bind:value={q} aria-label="Search" />
    <button onclick={() => (showFilters = !showFilters)} aria-expanded={showFilters}>
      Filters{activeCount ? ` (${activeCount})` : ''}
    </button>
  </div>

  {#if showFilters}
    <div class="card field-grid">
      <div>
        <label for="f-inst">Instrument</label>
        <select id="f-inst" bind:value={instrument}>
          <option value="">Any</option>
          {#each INSTRUMENTS as i (i)}<option value={i}>{i}</option>{/each}
        </select>
      </div>
      <div>
        <label for="f-kind">Kind</label>
        <select id="f-kind" bind:value={kind}>
          <option value="">Any</option>
          <option value="tune">Tune</option>
          <option value="song">Song</option>
        </select>
      </div>
      <div>
        <label for="f-type">Type</label>
        <select id="f-type" bind:value={tuneType}>
          <option value="">Any</option>
          {#each types as t (t)}<option value={t}>{t}</option>{/each}
        </select>
      </div>
      <div>
        <label for="f-key">Key</label>
        <select id="f-key" bind:value={key}>
          <option value="">Any</option>
          {#each keys as k (k)}<option value={k}>{k}</option>{/each}
        </select>
      </div>
      <div>
        <label for="f-ready">Readiness</label>
        <select id="f-ready" bind:value={readiness}>
          <option value="">Any</option>
          {#each Object.entries(READINESS_LABELS) as [v, l] (v)}<option value={v}>{l}</option>{/each}
        </select>
      </div>
      <div class="row" style="align-items: end">
        <button class="ghost" onclick={clearFilters} disabled={!activeCount}>Clear</button>
      </div>
    </div>
  {/if}

  {#if $pieces === undefined}
    <p class="muted">Loading…</p>
  {:else if all.length === 0}
    <div class="empty card">
      <p><strong>Your library is empty.</strong></p>
      <p>Use <em>Quick add</em> for a tune you only know by ear, or <em>Add</em> to paste ABC or a chord chart.</p>
      <p>Already have songs in a spreadsheet, or a library file from another device? <a href="#/import">Import them</a>.</p>
    </div>
  {:else if filtered.length === 0}
    <p class="empty">Nothing matches. <button class="ghost" onclick={() => { q = ''; clearFilters(); }}>Show all</button></p>
  {:else}
    <ul class="list">
      {#each filtered as p (p.id)}
        <li>
          <a href={'#/piece/' + p.id}>
            <div class="grow">
              <div class="title">{p.title}</div>
              <div class="meta muted small">
                {[p.tuneType ?? (p.kind === 'song' ? 'song' : 'tune'), p.key, p.instruments.join(' · ')]
                  .filter(Boolean)
                  .join(' · ')}
                {#if p.format === 'none'}<span class="chip">to fill in</span>{/if}
              </div>
            </div>
            {#if p.practice.readiness}
              <span class="ready r{p.practice.readiness}" title={READINESS_LABELS[p.practice.readiness as Readiness]}>
                {p.practice.readiness}
              </span>
            {/if}
          </a>
        </li>
      {/each}
    </ul>
    <p class="muted small">{filtered.length} of {all.length}</p>
  {/if}
</div>

<QuickAdd bind:open={quickOpen} />

<style>
  .list { list-style: none; margin: 0; padding: 0; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden; }
  .list li + li { border-top: 1px solid var(--border); }
  .list a { display: flex; align-items: center; gap: 0.75rem; padding: 0.75rem 1rem; color: inherit; text-decoration: none; min-height: 56px; }
  .list a:active { background: var(--surface-2); }
  .title { font-weight: 600; }
  .meta { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; }
  .ready { width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; font-size: 0.8rem; font-weight: 700; background: var(--surface-2); color: var(--muted); }
  .ready.r3, .ready.r4 { background: var(--accent); color: var(--accent-text); }
</style>
