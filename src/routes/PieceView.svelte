<script lang="ts">
  import { onDestroy } from 'svelte';
  import { liveQuery } from 'dexie';
  import { db } from '../lib/db/schema';
  import { updatePieceDisplay } from '../lib/db/repo';
  import { READINESS_LABELS, type Piece, type ScrollMode } from '../lib/db/types';
  import { AutoScroller, stepTo } from '../lib/scroll/autoscroll';
  import { estimateAbc, estimateChordPro, formatDuration } from '../lib/music/timing';
  import { actionFor } from '../lib/platform/keys';
  import { holdWakeLock } from '../lib/platform/wakelock';
  import { openRecorder, recorderUI } from '../lib/media/recorder-ui.svelte';
  import { prefs, savePrefs, applyPrefsToDocument } from '../lib/prefs.svelte';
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
  let takeCount = $derived.by(() => {
    const id = params.id;
    return liveQuery(() => db.takes.where('pieceId').equals(id).filter((t) => !t.deletedAt).count());
  });

  // ---- Scroll state (per piece, saved back to the piece) ----
  let chartEl: HTMLElement | undefined = $state();
  let headerEl: HTMLElement | undefined = $state();
  let multiplier = $state(1);
  let mode = $state<ScrollMode>('smooth');
  let playing = $state(false);
  let ended = $state(false);
  let loadedFor = '';

  // Pick up the saved speed and mode when a (different) piece loads.
  $effect(() => {
    if (p && p.id !== loadedFor) {
      loadedFor = p.id;
      multiplier = p.display.scrollSpeed || 1;
      mode = p.display.scrollMode || 'smooth';
      scroller.reset();
    }
  });

  function estimate(piece: Piece) {
    if (piece.format === 'abc') return estimateAbc(piece.body, piece.bpm, piece.tuneType);
    if (piece.format === 'chordpro') return estimateChordPro(piece.body, piece.bpm);
    return null;
  }
  let est = $derived(p ? estimate(p) : null);
  let effectiveSeconds = $derived(est ? est.seconds / multiplier : 0);

  // The scrolled content is the notation or chord sheet itself, not the player above it.
  const content = () => chartEl?.querySelector<HTMLElement>('.paper, .sheet') ?? chartEl;

  const scroller = new AutoScroller({
    content,
    duration: () => est?.seconds ?? 60,
    multiplier: () => multiplier,
    onChange: (s) => {
      playing = s.playing;
      ended = s.ended;
    }
  });

  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  function setMultiplier(m: number) {
    multiplier = Math.round(Math.max(0.3, Math.min(3, m)) * 100) / 100;
    clearTimeout(saveTimer);
    const id = p?.id;
    saveTimer = setTimeout(() => id && updatePieceDisplay(id, { scrollSpeed: multiplier }), 600);
  }

  function setMode(m: ScrollMode) {
    mode = m;
    scroller.pause();
    if (p) void updatePieceDisplay(p.id, { scrollMode: m });
  }

  // Step targets: part starts in a tune, verses/choruses in a song (document y).
  function stepTargets(): number[] {
    const root = content();
    if (!root) return [];
    const docY = (el: Element) => el.getBoundingClientRect().top + window.scrollY;
    if (root.classList.contains('paper')) {
      const lines = root.querySelectorAll('.abcjs-staff-wrapper');
      const starts = (root.dataset.partLines ?? '').split(',').filter(Boolean).map(Number);
      const tops = starts.map((i) => lines[i]).filter(Boolean).map(docY);
      return tops.length ? tops : [...lines].map(docY);
    }
    return [...root.querySelectorAll('.paragraph')].map(docY);
  }

  const headerOffset = () => (headerEl?.offsetHeight ?? 56) + 8;

  function next() {
    if (mode === 'parts') stepTo(stepTargets(), 1, headerOffset());
    else window.scrollBy({ top: window.innerHeight * 0.6, behavior: 'smooth' });
  }
  function prev() {
    if (mode === 'parts') stepTo(stepTargets(), -1, headerOffset());
    else window.scrollBy({ top: -window.innerHeight * 0.6, behavior: 'smooth' });
  }
  function toggle() {
    if (mode === 'parts') next();
    else scroller.toggle();
  }

  // ---- Pedal / keyboard ----
  function onKey(e: KeyboardEvent) {
    // The recorder sheet sits on top: pedal presses mustn't scroll the chart underneath.
    if (!p || p.format === 'none' || recorderUI.open || (e.repeat && e.key === ' ')) return;
    const action = actionFor(e, prefs.keymap);
    if (!action) return;
    e.preventDefault();
    if (action === 'toggle') toggle();
    else if (action === 'next') next();
    else if (action === 'prev') prev();
    else if (action === 'faster') setMultiplier(multiplier + 0.05);
    else if (action === 'slower') setMultiplier(multiplier - 0.05);
  }

  // ---- Tap the music to pause ----
  function onChartClick(e: MouseEvent) {
    const t = e.target as HTMLElement;
    if (t.closest('button, a, input, select, .player, .abcjs-inline-audio')) return;
    if (playing) scroller.pause();
  }

  // Buttons keep focus after a tap; a later Space/Enter from a pedal would then
  // "click" the focused button as well as run our handler. Drop focus after taps.
  function blurAfter(fn: () => void) {
    return () => {
      fn();
      (document.activeElement as HTMLElement | null)?.blur?.();
    };
  }

  function toggleLarge() {
    prefs.largeType = !prefs.largeType;
    savePrefs();
    applyPrefsToDocument();
  }

  // Keep the screen on while a chart is open.
  const releaseWake = holdWakeLock();
  onDestroy(() => {
    releaseWake();
    scroller.destroy();
    clearTimeout(saveTimer);
  });

  function bump(field: 'transpose' | 'capo', delta: number) {
    if (!p) return;
    let v = p.display[field] + delta;
    if (field === 'transpose') v = ((v + 6 + 12 * 4) % 12) - 6; // keep within -6..+5
    else v = Math.max(0, Math.min(11, v));
    void updatePieceDisplay(p.id, { [field]: v });
  }

  const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
</script>

<svelte:window onkeydown={onKey} />

{#if p === undefined}
  <div class="page"><p class="muted">Loading…</p></div>
{:else if !p || p.deletedAt}
  <div class="page"><p>This piece isn't in the library. <a href="#/">Back</a></p></div>
{:else}
  <header class="bar" bind:this={headerEl}>
    <a class="btn ghost icon" href="#/" aria-label="Back to library">←</a>
    <div class="grow titles">
      <h1>{p.title}</h1>
      <div class="muted small">
        {[p.tuneType, p.key, p.bpm ? `${p.bpm} bpm` : '', p.practice.readiness ? READINESS_LABELS[p.practice.readiness] : '']
          .filter(Boolean)
          .join(' · ')}
        {#if $takeCount}<a class="takes" href={'#/takes?piece=' + p.id}>· {$takeCount} take{$takeCount > 1 ? 's' : ''}</a>{/if}
      </div>
    </div>
    <button class="icon" class:primary={prefs.largeType} onclick={blurAfter(toggleLarge)} aria-label="Large type" title="Large type">Aa</button>
    <button class="icon rec" onclick={blurAfter(() => { scroller.pause(); openRecorder({ pieceId: p!.id }); })} aria-label="Record a take" title="Record a take">●</button>
    <a class="btn" href={'#/piece/' + p.id + '/edit'}>Edit</a>
  </header>

  {#if p.format !== 'none'}
    <div class="controls">
      <div class="ctl">
        <span class="muted small">Transpose</span>
        <button class="icon" onclick={blurAfter(() => bump('transpose', -1))} aria-label="Transpose down">−</button>
        <button class="val" onclick={blurAfter(() => p && updatePieceDisplay(p.id, { transpose: 0 }))} title="Reset">
          {signed(p.display.transpose)}
        </button>
        <button class="icon" onclick={blurAfter(() => bump('transpose', 1))} aria-label="Transpose up">+</button>
      </div>
      {#if p.format === 'chordpro'}
        <div class="ctl">
          <span class="muted small">Capo</span>
          <button class="icon" onclick={blurAfter(() => bump('capo', -1))} aria-label="Capo down">−</button>
          <span class="val">{p.display.capo || 'none'}</span>
          <button class="icon" onclick={blurAfter(() => bump('capo', 1))} aria-label="Capo up">+</button>
        </div>
      {/if}
    </div>
  {/if}

  <!-- Tap-to-pause is a convenience; the keyboard/pedal equivalent is the toggle key. -->
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
  <article class="chart" bind:this={chartEl} onclick={onChartClick}>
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

  {#if p.format !== 'none'}
    <div class="scrollbar" role="toolbar" aria-label="Auto-scroll">
      <button class="icon" onclick={blurAfter(() => scroller.reset())} aria-label="Back to top" title="Back to top">⤒</button>
      {#if mode === 'smooth'}
        <button class="icon" onclick={blurAfter(() => setMultiplier(multiplier - 0.05))} aria-label="Slower">−</button>
        <button class="speed" onclick={blurAfter(() => setMultiplier(1))} title="Reset speed">
          <strong>{Math.round(multiplier * 100)}%</strong>
          <span class="muted">{formatDuration(effectiveSeconds)}</span>
        </button>
        <button class="icon" onclick={blurAfter(() => setMultiplier(multiplier + 0.05))} aria-label="Faster">+</button>
        <button class="play primary" onclick={blurAfter(toggle)} aria-label={playing ? 'Pause' : 'Start scrolling'}>
          {playing ? '❚❚' : ended ? '↻' : '▶'}
        </button>
      {:else}
        <button class="step" onclick={blurAfter(prev)} aria-label="Previous part">◀ Back</button>
        <button class="step primary" onclick={blurAfter(next)} aria-label="Next part">Next ▶</button>
      {/if}
      <div class="mode" role="group" aria-label="Scroll mode">
        <button class:on={mode === 'smooth'} onclick={blurAfter(() => setMode('smooth'))}>Smooth</button>
        <button class:on={mode === 'parts'} onclick={blurAfter(() => setMode('parts'))}>
          {p.format === 'abc' ? 'Parts' : 'Verses'}
        </button>
      </div>
    </div>
  {/if}
{/if}

<style>
  .rec { color: var(--danger); }
  .takes { color: inherit; }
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
  /* Bottom padding of most of a screen, so the last lines can reach the reading line. */
  .chart { padding: 0.5rem 1rem 70vh; max-width: 960px; margin: 0 auto; }
  .notes { margin-top: 1.5rem; }
  .notes p { white-space: pre-wrap; margin: 0; }

  .scrollbar {
    position: fixed; inset: auto 0 0 0; z-index: 20;
    display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap; justify-content: center;
    padding: 0.5rem 0.75rem calc(0.5rem + env(safe-area-inset-bottom));
    background: color-mix(in srgb, var(--surface) 94%, transparent);
    border-top: 1px solid var(--border);
    backdrop-filter: blur(6px);
  }
  .speed { flex-direction: column; gap: 0; min-width: 4.5rem; line-height: 1.1; padding: 0.3rem 0.5rem; }
  .speed span { font-size: 0.75rem; }
  .play { min-width: 64px; min-height: 52px; font-size: 1.3rem; border-radius: 14px; }
  .step { min-width: 6rem; min-height: 52px; }
  .mode { display: inline-flex; border: 1px solid var(--border); border-radius: 10px; overflow: hidden; margin-left: 0.25rem; }
  .mode button { border: none; border-radius: 0; min-height: 40px; padding: 0.3rem 0.7rem; font-size: 0.85rem; background: transparent; }
  .mode button.on { background: var(--surface-2); font-weight: 600; }
</style>
