<script lang="ts">
  import { liveQuery } from 'dexie';
  import { router } from 'svelte-spa-router';
  import { db } from '../lib/db/schema';
  import { listTakes, updateTake, deleteTake } from '../lib/db/repo';
  import type { Take } from '../lib/db/types';
  import { openRecorder } from '../lib/media/recorder-ui.svelte';
  import { formatBytes } from '../lib/media/recorder';
  import { formatClock } from '../lib/practice/session';
  import TakePlayer from '../components/TakePlayer.svelte';

  const takes = liveQuery(() => listTakes());
  const piecesQ = liveQuery(() => db.pieces.toArray());
  let titles = $derived(new Map(($piecesQ ?? []).map((p) => [p.id, p.title])));

  // #/takes?piece=<id> narrows the list to one piece (linked from the chart view).
  let pieceFilter = $derived(new URLSearchParams(router.querystring ?? '').get('piece') ?? '');
  let starredOnly = $state(false);
  let openId = $state<string | null>(null);
  let confirmDelete = $state<string | null>(null);

  let shown = $derived(
    ($takes ?? []).filter((t) => (!pieceFilter || t.pieceId === pieceFilter) && (!starredOnly || t.starred))
  );
  let totalBytes = $derived(($takes ?? []).reduce((n, t) => n + (t.sizeBytes || 0), 0));

  function dayLabel(t: number) {
    const d = new Date(t);
    if (d.toDateString() === new Date().toDateString()) return 'Today';
    if (d.toDateString() === new Date(Date.now() - 86_400_000).toDateString()) return 'Yesterday';
    return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  }
  let grouped = $derived.by(() => {
    const out: { day: string; items: Take[] }[] = [];
    for (const t of shown) {
      const day = dayLabel(t.createdAt);
      if (out.at(-1)?.day !== day) out.push({ day, items: [] });
      out.at(-1)!.items.push(t);
    }
    return out;
  });

  const time = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const title = (t: Take) => (t.pieceId ? (titles.get(t.pieceId) ?? 'Removed piece') : 'Untitled take');

  async function remove(t: Take) {
    confirmDelete = null;
    if (openId === t.id) openId = null;
    await deleteTake(t);
  }
</script>

<div class="page stack">
  <div class="row">
    <h1 class="grow">Takes</h1>
    <button class="primary" onclick={() => openRecorder({ pieceId: pieceFilter || undefined })}>● Record</button>
  </div>

  <div class="row filters">
    <label class="row chk"><input type="checkbox" bind:checked={starredOnly} /> Starred only</label>
    {#if pieceFilter}
      <a class="chip" href="#/takes">{titles.get(pieceFilter) ?? 'One piece'} ✕</a>
    {/if}
  </div>

  {#if $takes === undefined}
    <p class="muted">Loading…</p>
  {:else if !shown.length}
    <p class="muted">
      {($takes ?? []).length ? 'No takes match.' : 'No takes yet. Record from here, from a chart (●) or during a session.'}
    </p>
  {/if}

  {#each grouped as g (g.day)}
    <div>
      <h3 class="muted small day">{g.day}</h3>
      <ul class="list card">
        {#each g.items as t (t.id)}
          <li>
            <div class="rowline">
              <button class="star" class:on={t.starred} onclick={() => updateTake(t.id, { starred: !t.starred })}
                aria-label={t.starred ? 'Unstar' : 'Star'} aria-pressed={t.starred}>{t.starred ? '★' : '☆'}</button>
              <button class="main" onclick={() => (openId = openId === t.id ? null : t.id)} aria-expanded={openId === t.id}>
                <svg class="kind" viewBox="0 0 24 24" role="img" aria-label={t.kind}>
                  <path d={t.kind === 'video' ? 'M3 7h12v10H3zM15 10l6-3v10l-6-3' : 'M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zM6 11a6 6 0 0 0 12 0M12 17v4'} />
                </svg>
                <span class="grow">
                  <span class="t">{title(t)}</span>
                  <span class="muted small">{time(t.createdAt)}{t.instrument ? ` · ${t.instrument}` : ''}</span>
                </span>
                <span class="muted small">{formatClock(t.durationMs)}</span>
              </button>
            </div>
            {#if openId === t.id}
              <div class="detail stack">
                <TakePlayer take={t} />
                <div class="muted small">
                  {formatBytes(t.sizeBytes)} · {t.mimeType.split(';')[0]}
                  {#if t.processingOff === false} · <span class="warn">recorded with Chrome's audio processing on</span>{/if}
                </div>
                <div class="row">
                  {#if t.pieceId && titles.has(t.pieceId)}
                    <a class="btn ghost small" href={'#/piece/' + t.pieceId}>Open chart</a>
                  {/if}
                  <span class="grow"></span>
                  {#if confirmDelete === t.id}
                    <span class="small">Delete for good?</span>
                    <button class="ghost small" onclick={() => (confirmDelete = null)}>Keep</button>
                    <button class="danger small" onclick={() => remove(t)}>Delete</button>
                  {:else}
                    <button class="ghost small danger-text" onclick={() => (confirmDelete = t.id)}>Delete</button>
                  {/if}
                </div>
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    </div>
  {/each}

  {#if ($takes ?? []).length}
    <p class="muted small">{($takes ?? []).length} takes · {formatBytes(totalBytes)} on this device. Full backups include them.</p>
  {/if}
</div>

<style>
  .small { font-size: 0.85rem; }
  .filters { align-items: center; gap: 0.75rem; flex-wrap: wrap; }
  .chk { color: var(--text); align-items: center; }
  .chk input { width: auto; min-height: 0; }
  .chip { text-decoration: none; }
  .day { margin: 0.5rem 0 0.3rem; font-weight: 600; }
  .list { list-style: none; margin: 0; padding: 0; }
  .list > li + li { border-top: 1px solid var(--border); }
  .rowline { display: flex; align-items: center; }
  .star { border: none; background: transparent; font-size: 1.3rem; min-width: 48px; color: var(--muted); }
  .star.on { color: var(--gold); }
  .main { flex: 1; border: none; background: transparent; justify-content: flex-start; text-align: left; gap: 0.6rem; padding-left: 0; }
  .main .grow { display: flex; flex-direction: column; min-width: 0; }
  .t { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .detail { padding: 0 1rem 0.9rem; }
  .warn { color: var(--gold); }
  .kind { width: 20px; height: 20px; flex: none; fill: none; stroke: var(--muted); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  .danger-text { color: var(--danger); }
</style>
