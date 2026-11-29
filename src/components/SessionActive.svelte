<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { liveQuery } from 'dexie';
  import { db } from '../lib/db/schema';
  import { updateSession, updatePiece, softDelete } from '../lib/db/repo';
  import type { Piece, Session } from '../lib/db/types';
  import { clock } from '../lib/practice/active.svelte';
  import {
    activeMs, currentBlockIndex, blockRemainingMs, blockElapsedMs, goToBlock,
    pausePatch, resumePatch, endPatch, formatClock, formatSpan, isPaused
  } from '../lib/practice/session';
  import { chime, unlockAudio } from '../lib/practice/chime';
  import { holdWakeLock } from '../lib/platform/wakelock';
  import PiecePicker from './PiecePicker.svelte';

  let { session: s, onended }: { session: Session; onended?: (summary: string) => void } = $props();

  const piecesQ = liveQuery(() => db.pieces.toArray());
  let byId = $derived(new Map(($piecesQ ?? []).map((p) => [p.id, p])));

  let active = $derived(activeMs(s, clock.now));
  let paused = $derived(isPaused(s));
  let cur = $derived(currentBlockIndex(s));
  let block = $derived(cur >= 0 ? s.blocks[cur] : null);
  let remaining = $derived(block ? blockRemainingMs(block, active) : 0);
  let pickerOpen = $state(false);
  let confirming = $state<'end' | 'discard' | null>(null);
  // Copied once: the component is re-created per session (keyed), and the textarea
  // is the source of truth while typing.
  let notes = $state(untrack(() => s.notes));
  // Fixed for this component instance (keyed per session); safe to use after it ends.
  const sessionId = untrack(() => s.id);

  // Time's up: chime once per block. The flag is stored so a reload won't repeat it.
  $effect(() => {
    if (!block || paused || block.chimed || remaining > 0) return;
    chime();
    const blocks = s.blocks.map((b, i) => (i === cur ? { ...b, chimed: true } : b));
    void updateSession(s.id, { blocks });
  });

  // Keep the screen on during a session so the timer stays visible.
  const release = holdWakeLock();

  // Notes save as you type.
  let notesTimer: ReturnType<typeof setTimeout> | undefined;
  function onNotes() {
    clearTimeout(notesTimer);
    notesTimer = setTimeout(() => updateSession(sessionId, { notes }), 500);
  }
  onDestroy(() => {
    release();
    if (notesTimer) {
      clearTimeout(notesTimer);
      void updateSession(sessionId, { notes });
    }
  });

  function go(to?: number) {
    unlockAudio();
    void updateSession(s.id, { blocks: goToBlock(s, active, to) });
  }

  function togglePause() {
    unlockAudio();
    const now = Date.now();
    void updateSession(s.id, paused ? resumePatch(s, now) : pausePatch(s, now));
  }

  function addPractised(p: Piece) {
    void updateSession(s.id, { pieces: [...s.pieces, { pieceId: p.id, at: Date.now() }] });
  }

  function rate(i: number, r: number) {
    const pieces = s.pieces.map((x, j) => (j === i ? { ...x, rating: x.rating === r ? undefined : r } : x));
    void updateSession(s.id, { pieces });
  }

  function removePractised(i: number) {
    void updateSession(s.id, { pieces: s.pieces.filter((_, j) => j !== i) });
  }

  // Copy everything needed up front: once the end is saved, the parent sees no
  // active session and this component's `session` prop becomes null mid-function.
  async function end() {
    const now = Date.now();
    clearTimeout(notesTimer);
    notesTimer = undefined;
    const snap = $state.snapshot(s) as Session;
    const pieces = new Map(byId);
    const patch = endPatch({ ...snap, notes }, now);
    const practisedIds = [...new Set(snap.pieces.map((x) => x.pieceId))];
    const summary =
      `Logged ${formatSpan(activeMs({ ...snap, ...patch }, now))} of ${snap.instrument}` +
      (practisedIds.length ? `, ${practisedIds.length} piece${practisedIds.length > 1 ? 's' : ''}` : '') +
      '.';
    // Everything practised gets its "last practised" date, with no typing.
    // Done before closing the session so it can't be skipped.
    for (const id of practisedIds) {
      const p = pieces.get(id);
      if (p) await updatePiece(id, { practice: { ...p.practice, lastPractised: now } });
    }
    await updateSession(snap.id, { ...patch, notes });
    onended?.(summary);
  }

  async function discard() {
    clearTimeout(notesTimer);
    notesTimer = undefined;
    const id = s.id;
    await softDelete(db.sessions, id);
    onended?.('Session discarded.');
  }
</script>

<div class="stack">
  <section class="card timer" class:paused>
    <div class="row top">
      <span class="chip cap">{s.instrument}</span>
      <span class="chip">{s.templateName ?? 'Free play'}</span>
      <span class="grow"></span>
      <button onclick={togglePause}>{paused ? '▶ Resume' : '❚❚ Pause'}</button>
    </div>

    {#if block}
      <div class="blockname">{block.name}</div>
      {#if block.hint}<div class="muted small">{block.hint}</div>{/if}
      <div class="big" class:over={remaining <= 0}>{formatClock(remaining)}</div>
      <div class="muted small">
        {remaining <= 0 ? 'Time is up for this block. Carry on, or move on when ready.' : 'left in this block'} ·
        session {formatClock(active)}
      </div>
      <div class="row center">
        <button class="primary next" class:pulse={remaining <= 0} onclick={() => go()}>
          {cur < s.blocks.length - 1 ? `Next: ${s.blocks[cur + 1].name} ▶` : 'Finish blocks ▶'}
        </button>
      </div>
    {:else}
      <div class="blockname">{s.blocks.length ? 'Blocks done' : 'Free play'}</div>
      <div class="big">{formatClock(active)}</div>
      <div class="muted small">{paused ? 'Paused' : 'Session time'}</div>
    {/if}
  </section>

  {#if s.blocks.length}
    <ol class="blocks card">
      {#each s.blocks as b, i (i)}
        <li class:current={i === cur} class:done={b.endMs != null}>
          <button class="blockbtn" onclick={() => go(i)} disabled={i === cur}>
            <span class="grow">{b.name}</span>
            <span class="muted small">
              {b.startMs != null ? `${formatClock(blockElapsedMs(b, active))} / ` : ''}{b.plannedMin} min
            </span>
          </button>
        </li>
      {/each}
    </ol>
  {/if}

  <section class="card stack">
    <div class="row">
      <h2 class="grow">Pieces practised</h2>
      <button onclick={() => (pickerOpen = true)}>+ Add</button>
    </div>
    {#if !s.pieces.length}
      <p class="muted small">Add what you play. Rate how it went: 1 rough, 5 clean.</p>
    {/if}
    {#each s.pieces as x, i (x.at + x.pieceId)}
      {@const p = byId.get(x.pieceId)}
      <div class="practised">
        <a class="grow title" href={'#/piece/' + x.pieceId}>{p?.title ?? 'Removed piece'}</a>
        <div class="stars" role="group" aria-label="Rating">
          {#each [1, 2, 3, 4, 5] as r (r)}
            <button class="rate" class:on={(x.rating ?? 0) >= r} onclick={() => rate(i, r)} aria-label={`Rate ${r}`}>{r}</button>
          {/each}
        </div>
        <button class="ghost icon" onclick={() => removePractised(i)} aria-label="Remove">✕</button>
      </div>
    {/each}
  </section>

  <section class="card stack">
    <label for="s-notes">Notes</label>
    <textarea id="s-notes" class="notes" bind:value={notes} oninput={onNotes} placeholder="What went well, what to work on next time…"></textarea>
  </section>

  {#if confirming === 'end'}
    <div class="card stack confirm">
      <p><strong>End this session?</strong> It will be saved to your log.</p>
      <div class="row">
        <button class="ghost" onclick={() => (confirming = null)}>Keep going</button>
        <button class="primary" onclick={end}>End and save</button>
      </div>
    </div>
  {:else if confirming === 'discard'}
    <div class="card stack confirm">
      <p><strong>Discard this session?</strong> It won't appear in your log.</p>
      <div class="row">
        <button class="ghost" onclick={() => (confirming = null)}>Keep it</button>
        <button class="danger" onclick={discard}>Discard</button>
      </div>
    </div>
  {:else}
    <div class="row">
      <button class="ghost danger-text" onclick={() => (confirming = 'discard')}>Discard</button>
      <span class="grow"></span>
      <button class="primary endbtn" onclick={() => (confirming = 'end')}>End session</button>
    </div>
  {/if}
</div>

<PiecePicker bind:open={pickerOpen} instrument={s.instrument} onpick={addPractised} />

<style>
  .timer { text-align: center; }
  .timer.paused { opacity: 0.75; }
  .top { text-align: left; margin-bottom: 0.5rem; }
  .cap { text-transform: capitalize; }
  .blockname { font-size: 1.3rem; font-weight: 700; }
  .big { font-size: clamp(3.2rem, 16vw, 5rem); font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.1; margin: 0.25rem 0; }
  .big.over { color: var(--gold); }
  .small { font-size: 0.85rem; }
  .center { justify-content: center; margin-top: 0.75rem; }
  .next { min-height: 52px; padding: 0.6rem 1.2rem; }
  .pulse { animation: pulse 1.6s ease-in-out infinite; }
  @keyframes pulse { 50% { box-shadow: 0 0 0 6px color-mix(in srgb, var(--accent) 30%, transparent); } }
  @media (prefers-reduced-motion: reduce) { .pulse { animation: none; } }
  .blocks { list-style: none; margin: 0; padding: 0.25rem; }
  .blocks li + li { border-top: 1px solid var(--border); }
  .blockbtn { width: 100%; border: none; background: transparent; justify-content: flex-start; text-align: left; }
  .blockbtn:disabled { opacity: 1; }
  .blocks li.current .blockbtn { font-weight: 700; color: var(--accent); }
  .blocks li.done:not(.current) .blockbtn { color: var(--muted); }
  .practised { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; border-top: 1px solid var(--border); padding-top: 0.5rem; }
  .title { color: var(--text); font-weight: 600; text-decoration: none; min-width: 8rem; }
  .stars { display: flex; gap: 0.25rem; }
  .rate { min-width: 38px; min-height: 38px; padding: 0; border-radius: 50%; font-size: 0.85rem; }
  .rate.on { background: var(--accent); color: var(--accent-text); border-color: var(--accent); }
  .notes { font-family: var(--font); min-height: 5rem; }
  .confirm { border-color: var(--accent); }
  .danger-text { color: var(--danger); }
  .endbtn { min-height: 52px; padding: 0.6rem 1.4rem; }
</style>
