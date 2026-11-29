<script lang="ts">
  import { untrack } from 'svelte';
  import { push, replace } from 'svelte-spa-router';
  import { db } from '../lib/db/schema';
  import { addPiece, updatePiece, deletePiece } from '../lib/db/repo';
  import { INSTRUMENTS, TUNE_TYPES, READINESS_LABELS, type Piece, type PieceKind, type BodyFormat, type Readiness } from '../lib/db/types';
  import { detectFormat, type DetectedFormat } from '../lib/music/detect';
  import { parseAbcMeta } from '../lib/music/abc';
  import { chordProMeta, chordsOverWordsToChordPro } from '../lib/music/chordpro';
  import { prefs } from '../lib/prefs.svelte';

  let { params = {} }: { params?: { id?: string } } = $props();

  let existing = $state<Piece | null>(null);
  let loaded = $state(false);

  let title = $state('');
  let aliases = $state('');
  let kind = $state<PieceKind>(prefs.lastInstrument === 'guitar' ? 'song' : 'tune');
  let instruments = $state<string[]>([prefs.lastInstrument]);
  let tuneType = $state('');
  let key = $state('');
  let bpm = $state<number | undefined>();
  let body = $state('');
  let notes = $state('');
  let tags = $state('');
  let sourceUrl = $state('');
  let readiness = $state<Readiness>(0);

  // Load (or reset) whenever the id changes: the router reuses this component for
  // /add and /piece/:id/edit, so onMount alone would keep stale fields.
  $effect(() => {
    const id = params.id;
    untrack(() => void load(id));
  });

  async function load(id: string | undefined) {
    loaded = false;
    existing = null;
    title = aliases = tuneType = key = notes = tags = sourceUrl = body = '';
    bpm = undefined;
    readiness = 0;
    kind = prefs.lastInstrument === 'guitar' ? 'song' : 'tune';
    instruments = [prefs.lastInstrument];
    if (id) {
      const p = await db.pieces.get(id);
      if (!p || p.deletedAt) {
        replace('/');
        return;
      }
      existing = p;
      title = p.title;
      aliases = p.aliases.join(', ');
      kind = p.kind;
      instruments = [...p.instruments];
      tuneType = p.tuneType ?? '';
      key = p.key ?? '';
      bpm = p.bpm;
      body = p.body;
      notes = p.notes;
      tags = p.tags.join(', ');
      sourceUrl = p.source?.url ?? '';
      readiness = p.practice.readiness;
    }
    loaded = true;
  }

  let detected = $derived<DetectedFormat>(detectFormat(body));

  const FORMAT_LABEL: Record<DetectedFormat, string> = {
    abc: 'ABC notation',
    chordpro: 'ChordPro',
    'chords-over-words': 'Chords over lyrics (not ChordPro yet)',
    plain: 'Plain text',
    empty: 'Empty'
  };

  function convert() {
    body = chordsOverWordsToChordPro(body, title || undefined);
  }

  // Fill blank fields from the notation's own headers. Never overwrite what the user typed.
  function fillFromBody() {
    if (detected === 'abc') {
      const m = parseAbcMeta(body);
      kind = 'tune';
      if (!title && m.title) title = m.title;
      if (!aliases && m.aliases.length) aliases = m.aliases.join(', ');
      if (!key && m.key) key = m.key;
      if (!tuneType && m.rhythm) tuneType = m.rhythm;
      if (!bpm && m.bpm) bpm = m.bpm;
    } else if (detected === 'chordpro') {
      const m = chordProMeta(body);
      kind = 'song';
      if (!title && m.title) title = m.title;
      if (!key && m.key) key = m.key;
      if (!bpm && m.bpm) bpm = m.bpm;
    }
  }

  function onPaste() {
    // Run after the pasted text lands in the textarea.
    setTimeout(fillFromBody, 0);
  }

  function toggleInstrument(i: string) {
    instruments = instruments.includes(i) ? instruments.filter((x) => x !== i) : [...instruments, i];
  }

  const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

  async function save(e: SubmitEvent) {
    e.preventDefault();
    fillFromBody();
    if (!title.trim()) {
      title = kind === 'song' ? 'Untitled song' : 'Untitled tune';
    }
    const format: BodyFormat = detected === 'abc' ? 'abc' : detected === 'chordpro' ? 'chordpro' : 'none';
    const data: Partial<Piece> = {
      title: title.trim(),
      aliases: list(aliases),
      kind,
      instruments: instruments.length ? instruments : [prefs.lastInstrument],
      tuneType: tuneType || undefined,
      key: key.trim() || undefined,
      bpm: bpm || undefined,
      format,
      body,
      notes,
      tags: list(tags),
      source: sourceUrl.trim()
        ? { kind: /thesession\.org/.test(sourceUrl) ? 'thesession' : 'other', url: sourceUrl.trim() }
        : existing?.source
    };
    // IndexedDB can't store Svelte's reactive proxies (arrays and objects held in
    // $state), so hand it a plain snapshot.
    if (existing) {
      const plain = $state.snapshot({ ...data, practice: { ...existing.practice, readiness } }) as Partial<Piece>;
      await updatePiece(existing.id, plain);
      replace('/piece/' + existing.id);
    } else {
      // Start with the capo the chart was written for, so its chord shapes show as written.
      const chartCapo = format === 'chordpro' ? chordProMeta(body).capo ?? 0 : 0;
      const p = await addPiece({
        ...(data as Piece),
        practice: { readiness },
        display: { transpose: 0, capo: chartCapo, scrollSpeed: 1, scrollMode: 'smooth' }
      });
      replace('/piece/' + p.id);
    }
  }

  async function remove() {
    if (!existing) return;
    if (!confirm(`Delete "${existing.title}"? Its recordings are kept.`)) return;
    await deletePiece(existing.id);
    push('/');
  }
</script>

{#if loaded}
  <form class="page stack" onsubmit={save}>
    <div class="row">
      <button type="button" class="ghost icon" onclick={() => history.back()} aria-label="Back">←</button>
      <h1 class="grow">{existing ? 'Edit' : 'Add a piece'}</h1>
      <button type="submit" class="primary">Save</button>
    </div>

    <div class="card stack">
      <div>
        <label for="e-title">Title</label>
        <input id="e-title" bind:value={title} placeholder="Taken from the notation if left blank" />
      </div>
      <div class="field-grid">
        <div>
          <span class="lbl">Kind</span>
          <div class="row">
            <button type="button" class:primary={kind === 'tune'} onclick={() => (kind = 'tune')}>Tune</button>
            <button type="button" class:primary={kind === 'song'} onclick={() => (kind = 'song')}>Song</button>
          </div>
        </div>
        <div>
          <span class="lbl">Instruments</span>
          <div class="row">
            {#each INSTRUMENTS as i (i)}
              <button type="button" class="cap" class:primary={instruments.includes(i)} onclick={() => toggleInstrument(i)}>{i}</button>
            {/each}
          </div>
        </div>
      </div>
    </div>

    <div class="card stack">
      <div class="row">
        <label for="e-body" class="grow">Notation or chart: paste ABC, ChordPro, or chords over lyrics</label>
        {#if detected !== 'empty'}<span class="chip">{FORMAT_LABEL[detected]}</span>{/if}
      </div>
      <textarea id="e-body" bind:value={body} onpaste={onPaste} spellcheck="false" autocapitalize="off"
        placeholder={'X:1\nT:The Silver Spear\nR:reel\nK:D\n...\n\nor\n\n{title: Song}\n[G]Words with [C]chords'}></textarea>
      {#if detected === 'chords-over-words'}
        <div class="banner warn row">
          <span class="grow">This looks like chords written above the lyrics.</span>
          <button type="button" class="primary" onclick={convert}>Convert to ChordPro</button>
        </div>
      {:else if detected === 'abc' || detected === 'chordpro'}
        <button type="button" class="ghost small" onclick={fillFromBody}>Fill blank fields from the {detected === 'abc' ? 'ABC' : 'ChordPro'}</button>
      {/if}
    </div>

    <div class="card field-grid">
      <div>
        <label for="e-type">Type</label>
        <select id="e-type" bind:value={tuneType}>
          <option value="">—</option>
          {#each TUNE_TYPES as t (t)}<option value={t}>{t}</option>{/each}
          {#if tuneType && !(TUNE_TYPES as readonly string[]).includes(tuneType)}<option value={tuneType}>{tuneType}</option>{/if}
        </select>
      </div>
      <div>
        <label for="e-key">Key</label>
        <input id="e-key" bind:value={key} placeholder="D, Ador, Gmaj…" />
      </div>
      <div>
        <label for="e-bpm">Tempo (BPM)</label>
        <input id="e-bpm" type="number" min="30" max="300" bind:value={bpm} />
      </div>
      <div>
        <label for="e-ready">Readiness</label>
        <select id="e-ready" bind:value={readiness}>
          {#each Object.entries(READINESS_LABELS) as [v, l] (v)}<option value={Number(v)}>{l}</option>{/each}
        </select>
      </div>
    </div>

    <div class="card stack">
      <div>
        <label for="e-aliases">Other names (comma separated)</label>
        <input id="e-aliases" bind:value={aliases} />
      </div>
      <div>
        <label for="e-tags">Tags (comma separated)</label>
        <input id="e-tags" bind:value={tags} placeholder="tuesday session, Donegal…" />
      </div>
      <div>
        <label for="e-src">Source link</label>
        <input id="e-src" type="url" bind:value={sourceUrl} placeholder="https://thesession.org/tunes/…" />
      </div>
      <div>
        <label for="e-notes">Notes</label>
        <textarea id="e-notes" class="notes" bind:value={notes}></textarea>
      </div>
    </div>

    {#if existing}
      <button type="button" class="danger" onclick={remove}>Delete piece</button>
    {/if}
  </form>
{/if}

<style>
  .lbl { display: block; font-size: 0.85rem; color: var(--muted); margin-bottom: 0.25rem; }
  .cap { text-transform: capitalize; }
  .notes { font-family: var(--font); min-height: 5rem; }
  .small { font-size: 0.85rem; align-self: flex-start; }
</style>
