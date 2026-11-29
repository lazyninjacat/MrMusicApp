<script lang="ts">
  import { liveQuery } from 'dexie';
  import { db } from '../lib/db/schema';
  import { updatePieceDisplay } from '../lib/db/repo';
  import { READINESS_LABELS } from '../lib/db/types';
  // Notation libraries are large; load them only when a chart is opened.
  const loadAbc = () => import('../components/ChartAbc.svelte');
  const loadChordPro = () => import('../components/ChartChordPro.svelte');

  let { params }: { params: { id: string } } = $props();

  // Re-created when the id changes: the router reuses this component when going
  // straight from one piece to another.
  let piece = $derived.by(() => {
    const id = params.id;
    return liveQuery(() => db.pieces.get(id));
  });
  let p = $derived($piece);

  function bump(field: 'transpose' | 'capo', delta: number) {
    if (!p) return;
    let v = p.display[field] + delta;
    if (field === 'transpose') v = ((v + 6 + 12 * 4) % 12) - 6; // keep within -6..+5
    else v = Math.max(0, Math.min(11, v));
    void updatePieceDisplay(p.id, { [field]: v });
  }

  const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
</script>

{#if p === undefined}
  <div class="page"><p class="muted">Loading…</p></div>
{:else if !p || p.deletedAt}
  <div class="page"><p>This piece isn't in the library. <a href="#/">Back</a></p></div>
{:else}
  <header class="bar">
    <a class="btn ghost icon" href="#/" aria-label="Back to library">←</a>
    <div class="grow titles">
      <h1>{p.title}</h1>
      <div class="muted small">
        {[p.tuneType, p.key, p.bpm ? `${p.bpm} bpm` : '', p.practice.readiness ? READINESS_LABELS[p.practice.readiness] : '']
          .filter(Boolean)
          .join(' · ')}
      </div>
    </div>
    <a class="btn" href={'#/piece/' + p.id + '/edit'}>Edit</a>
  </header>

  {#if p.format !== 'none'}
    <div class="controls">
      <div class="ctl">
        <span class="muted small">Transpose</span>
        <button class="icon" onclick={() => bump('transpose', -1)} aria-label="Transpose down">−</button>
        <button class="val" onclick={() => p && updatePieceDisplay(p.id, { transpose: 0 })} title="Reset">
          {signed(p.display.transpose)}
        </button>
        <button class="icon" onclick={() => bump('transpose', 1)} aria-label="Transpose up">+</button>
      </div>
      {#if p.format === 'chordpro'}
        <div class="ctl">
          <span class="muted small">Capo</span>
          <button class="icon" onclick={() => bump('capo', -1)} aria-label="Capo down">−</button>
          <span class="val">{p.display.capo || 'none'}</span>
          <button class="icon" onclick={() => bump('capo', 1)} aria-label="Capo up">+</button>
        </div>
      {/if}
    </div>
  {/if}

  <article class="chart">
    {#if p.format === 'abc'}
      {#await loadAbc() then { default: ChartAbc }}
        <ChartAbc abc={p.body} title={p.title} transpose={p.display.transpose} instrument={p.instruments[0]} />
      {/await}
    {:else if p.format === 'chordpro'}
      {#await loadChordPro() then { default: ChartChordPro }}
        <ChartChordPro text={p.body} transpose={p.display.transpose} capo={p.display.capo} />
      {/await}
    {:else}
      <div class="empty card">
        <p>No notation or chart yet.</p>
        <a class="btn primary" href={'#/piece/' + p.id + '/edit'}>Add ABC or a chord chart</a>
      </div>
    {/if}

    {#if p.notes}
      <section class="notes card">
        <h2>Notes</h2>
        <p>{p.notes}</p>
      </section>
    {/if}
    {#if p.source?.url}
      <p class="small"><a href={p.source.url} target="_blank" rel="noopener">Source ↗</a></p>
    {/if}
  </article>
{/if}

<style>
  .bar {
    position: sticky; top: 0; z-index: 10;
    display: flex; align-items: center; gap: 0.5rem;
    padding: 0.5rem 0.75rem; padding-top: max(0.5rem, env(safe-area-inset-top));
    background: var(--bg); border-bottom: 1px solid var(--border);
  }
  .titles h1 { font-size: 1.15rem; margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .small { font-size: 0.85rem; }
  .controls { display: flex; gap: 1rem; flex-wrap: wrap; padding: 0.5rem 0.75rem; }
  .ctl { display: flex; align-items: center; gap: 0.35rem; }
  .val { min-width: 3.2rem; text-align: center; font-weight: 600; justify-content: center; display: inline-flex; }
  span.val { padding: 0 0.25rem; }
  .chart { padding: 0.5rem 1rem 3rem; max-width: 960px; margin: 0 auto; }
  .notes { margin-top: 1.5rem; }
  .notes p { white-space: pre-wrap; margin: 0; }
</style>
