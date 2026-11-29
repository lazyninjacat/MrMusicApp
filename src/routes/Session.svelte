<script lang="ts">
  import { liveQuery } from 'dexie';
  import { db } from '../lib/db/schema';
  import { startSession, listSessions, softDelete } from '../lib/db/repo';
  import { INSTRUMENTS, type Session } from '../lib/db/types';
  import { activeSession } from '../lib/practice/active.svelte';
  import { templatesFor, totalMinutes, type SessionTemplate } from '../lib/practice/templates';
  import { initialBlocks, activeMs, formatSpan } from '../lib/practice/session';
  import { unlockAudio } from '../lib/practice/chime';
  import { prefs, savePrefs } from '../lib/prefs.svelte';
  import SessionActive from '../components/SessionActive.svelte';

  let instrument = $state(prefs.lastInstrument);
  let summary = $state('');
  let openHistory = $state<string | null>(null);

  const sessions = liveQuery(() => listSessions());
  const piecesQ = liveQuery(() => db.pieces.toArray());
  let titles = $derived(new Map(($piecesQ ?? []).map((p) => [p.id, p.title])));
  let history = $derived(($sessions ?? []).filter((s) => s.endedAt));

  function chooseInstrument(i: string) {
    instrument = i;
    prefs.lastInstrument = i;
    savePrefs();
  }

  async function start(t?: SessionTemplate) {
    unlockAudio(); // the chime needs audio unlocked by a tap
    summary = '';
    await startSession(instrument, t?.name, t ? initialBlocks(t.blocks) : []);
  }

  // Group history by day for a readable log.
  function dayLabel(t: number) {
    const d = new Date(t);
    const today = new Date();
    const yest = new Date(Date.now() - 86_400_000);
    if (d.toDateString() === today.toDateString()) return 'Today';
    if (d.toDateString() === yest.toDateString()) return 'Yesterday';
    return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  }
  let grouped = $derived.by(() => {
    const out: { day: string; items: Session[] }[] = [];
    for (const s of history.slice(0, 60)) {
      const day = dayLabel(s.startedAt);
      if (out.at(-1)?.day !== day) out.push({ day, items: [] });
      out.at(-1)!.items.push(s);
    }
    return out;
  });

  const time = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

  async function removeSession(id: string) {
    if (!confirm('Delete this session from your log?')) return;
    await softDelete(db.sessions, id);
  }
</script>

<div class="page stack">
  <h1>Practise</h1>

  {#if summary}<p class="banner">{summary}</p>{/if}

  {#if $activeSession === undefined}
    <p class="muted">Loading…</p>
  {:else if $activeSession}
    {#key $activeSession.id}
      <SessionActive session={$activeSession} onended={(m) => (summary = m)} />
    {/key}
  {:else}
    <section class="card stack">
      <div class="row" role="group" aria-label="Instrument">
        {#each INSTRUMENTS as i (i)}
          <button class="inst" class:primary={instrument === i} onclick={() => chooseInstrument(i)}>{i}</button>
        {/each}
      </div>
      <div class="starts">
        <button class="startcard" onclick={() => start()}>
          <strong>Free play</strong>
          <span class="muted small">Just a timer</span>
        </button>
        {#each templatesFor(instrument) as t (t.id)}
          <button class="startcard" onclick={() => start(t)}>
            <strong>{t.name}</strong>
            <span class="muted small">{t.blocks.map((b) => b.name).join(' · ')}</span>
            <span class="muted small">{totalMinutes(t)} min</span>
          </button>
        {/each}
      </div>
    </section>
  {/if}

  <section class="stack">
    <h2>Log</h2>
    {#if !history.length}
      <p class="muted small">Finished sessions appear here.</p>
    {/if}
    {#each grouped as g (g.day)}
      <div class="day">
        <h3 class="muted small">{g.day}</h3>
        <ul class="log card">
          {#each g.items as s (s.id)}
            <li>
              <button class="logrow" onclick={() => (openHistory = openHistory === s.id ? null : s.id)} aria-expanded={openHistory === s.id}>
                <span class="cap">{s.instrument}</span>
                <span class="muted small">{time(s.startedAt)} · {s.templateName ?? 'Free play'}</span>
                <span class="grow"></span>
                <span>{formatSpan(activeMs(s, s.endedAt!))}</span>
              </button>
              {#if openHistory === s.id}
                <div class="detail stack">
                  {#if s.pieces.length}
                    <ul class="plain">
                      {#each s.pieces as x (x.at + x.pieceId)}
                        <li>
                          <a href={'#/piece/' + x.pieceId}>{titles.get(x.pieceId) ?? 'Removed piece'}</a>
                          {#if x.rating}<span class="muted small"> · {x.rating}/5</span>{/if}
                        </li>
                      {/each}
                    </ul>
                  {:else}
                    <p class="muted small">No pieces logged.</p>
                  {/if}
                  {#if s.notes}<p class="notes">{s.notes}</p>{/if}
                  <button class="ghost small danger-text" onclick={() => removeSession(s.id)}>Delete session</button>
                </div>
              {/if}
            </li>
          {/each}
        </ul>
      </div>
    {/each}
  </section>
</div>

<style>
  .inst { text-transform: capitalize; flex: 1; }
  .starts { display: grid; gap: 0.6rem; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); }
  .startcard { flex-direction: column; align-items: flex-start; text-align: left; gap: 0.2rem; padding: 0.8rem 1rem; min-height: 84px; }
  .small { font-size: 0.85rem; }
  .cap { text-transform: capitalize; font-weight: 600; }
  .day h3 { margin: 0.5rem 0 0.3rem; font-weight: 600; }
  .log { list-style: none; margin: 0; padding: 0; }
  .log > li + li { border-top: 1px solid var(--border); }
  .logrow { width: 100%; border: none; background: transparent; justify-content: flex-start; gap: 0.6rem; }
  .detail { padding: 0 1rem 0.75rem; }
  .plain { margin: 0; padding-left: 1.1rem; }
  .notes { white-space: pre-wrap; margin: 0; }
  .danger-text { color: var(--danger); align-self: flex-start; }
</style>
