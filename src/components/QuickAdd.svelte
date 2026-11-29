<script lang="ts">
  import { addPiece } from '../lib/db/repo';
  import { INSTRUMENTS } from '../lib/db/types';
  import { prefs, savePrefs } from '../lib/prefs.svelte';

  let { open = $bindable(false), onadded }: { open?: boolean; onadded?: (id: string) => void } = $props();

  let title = $state('');
  let note = $state('');
  let instrument = $state(prefs.lastInstrument);
  let dialog: HTMLDialogElement | undefined = $state();
  let input: HTMLInputElement | undefined = $state();

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      setTimeout(() => input?.focus(), 50);
    } else if (!open && dialog.open) dialog.close();
  });

  // Tunes are often learned by ear before anyone knows the name, so a blank title
  // is allowed and gets a dated placeholder you can rename later.
  async function save(e: SubmitEvent) {
    e.preventDefault();
    const kind = instrument === 'guitar' ? 'song' : 'tune';
    const date = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    const p = await addPiece({
      title: title.trim() || `Untitled ${kind} (${date})`,
      instruments: [instrument],
      kind,
      notes: note.trim()
    });
    prefs.lastInstrument = instrument;
    savePrefs();
    title = '';
    note = '';
    open = false;
    onadded?.(p.id);
  }
</script>

<dialog bind:this={dialog} onclose={() => (open = false)}>
  <form class="stack" onsubmit={save}>
    <h2>Quick add</h2>
    <div>
      <label for="qa-title">Name (leave blank if you don't know it yet)</label>
      <input id="qa-title" bind:this={input} bind:value={title} autocomplete="off" placeholder="e.g. The Silver Spear" />
    </div>
    <div class="row">
      {#each INSTRUMENTS as i (i)}
        <button type="button" class:primary={instrument === i} onclick={() => (instrument = i)}>{i}</button>
      {/each}
    </div>
    <div>
      <label for="qa-note">Note (optional)</label>
      <input id="qa-note" bind:value={note} autocomplete="off" placeholder="Where you heard it, who played it…" />
    </div>
    <div class="row" style="justify-content: flex-end">
      <button type="button" class="ghost" onclick={() => (open = false)}>Cancel</button>
      <button type="submit" class="primary">Add</button>
    </div>
  </form>
</dialog>

<style>
  dialog {
    border: 1px solid var(--border);
    border-radius: 16px;
    background: var(--surface);
    color: var(--text);
    padding: 1.25rem;
    width: min(440px, calc(100vw - 32px));
  }
  dialog::backdrop { background: rgb(0 0 0 / 0.45); }
  button { text-transform: capitalize; }
</style>
