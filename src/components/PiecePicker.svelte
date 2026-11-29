<script lang="ts">
  import { liveQuery } from 'dexie';
  import { addPiece, listPieces } from '../lib/db/repo';
  import type { Piece } from '../lib/db/types';

  let {
    open = $bindable(false),
    instrument,
    exclude = [],
    onpick
  }: { open?: boolean; instrument: string; exclude?: string[]; onpick: (p: Piece) => void } = $props();

  const pieces = liveQuery(() => listPieces());
  let q = $state('');
  let allInstruments = $state(false);
  let dialog: HTMLDialogElement | undefined = $state();
  let input: HTMLInputElement | undefined = $state();

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) {
      q = '';
      dialog.showModal();
      setTimeout(() => input?.focus(), 50);
    } else if (!open && dialog.open) dialog.close();
  });

  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/^the\s+/, '');

  let matches = $derived(
    ($pieces ?? [])
      .filter((p) => allInstruments || p.instruments.includes(instrument))
      .filter((p) => !exclude.includes(p.id))
      .filter((p) => !q || [p.title, ...p.aliases].some((t) => norm(t).includes(norm(q))))
      // Least recently practised first: those are the ones that need attention.
      .sort((a, b) => (a.practice.lastPractised ?? 0) - (b.practice.lastPractised ?? 0))
      .slice(0, 50)
  );

  function pick(p: Piece) {
    onpick(p);
    open = false;
  }

  async function addNew() {
    const p = await addPiece({
      title: q.trim(),
      instruments: [instrument],
      kind: instrument === 'guitar' ? 'song' : 'tune'
    });
    pick(p);
  }

  const ago = (t?: number) => {
    if (!t) return 'never practised';
    const d = Math.floor((Date.now() - t) / 86_400_000);
    return d === 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
  };
</script>

<dialog bind:this={dialog} onclose={() => (open = false)}>
  <div class="stack">
    <div class="row">
      <h2 class="grow">Add a piece</h2>
      <button class="ghost icon" onclick={() => (open = false)} aria-label="Close">✕</button>
    </div>
    <input bind:this={input} type="search" bind:value={q} placeholder="Search, or type a new name" />
    <label class="row chk"><input type="checkbox" bind:checked={allInstruments} /> Show all instruments</label>
    <ul>
      {#each matches as p (p.id)}
        <li>
          <button class="item" onclick={() => pick(p)}>
            <span class="grow">{p.title}</span>
            <span class="muted small">{ago(p.practice.lastPractised)}</span>
          </button>
        </li>
      {/each}
    </ul>
    {#if q.trim()}
      <button class="primary" onclick={addNew}>Add “{q.trim()}” as a new {instrument === 'guitar' ? 'song' : 'tune'}</button>
    {:else if !matches.length}
      <p class="muted small">Nothing in the library for {instrument} yet. Type a name to add one.</p>
    {/if}
  </div>
</dialog>

<style>
  dialog {
    border: 1px solid var(--border); border-radius: 16px; background: var(--surface); color: var(--text);
    padding: 1rem; width: min(480px, calc(100vw - 24px)); max-height: 85vh;
  }
  dialog::backdrop { background: rgb(0 0 0 / 0.45); }
  ul { list-style: none; margin: 0; padding: 0; max-height: 45vh; overflow: auto; border: 1px solid var(--border); border-radius: 10px; }
  li + li { border-top: 1px solid var(--border); }
  .item { width: 100%; border: none; border-radius: 0; justify-content: flex-start; text-align: left; background: transparent; }
  .small { font-size: 0.8rem; }
  .chk { color: var(--text); font-size: 0.9rem; }
  .chk input { width: auto; min-height: 0; }
</style>
