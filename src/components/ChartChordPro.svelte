<script lang="ts">
  import { renderChordPro, type Rendered } from '../lib/music/chordpro';

  let { text, transpose = 0, capo = 0 }: { text: string; transpose?: number; capo?: number } = $props();

  let result = $derived.by<Rendered | { error: string }>(() => {
    try {
      return renderChordPro(text, { transpose, capo });
    } catch (e) {
      return { error: (e as Error).message };
    }
  });
</script>

{#if 'error' in result}
  <p class="banner warn">This chart couldn't be read as ChordPro: {result.error}</p>
  <pre>{text}</pre>
{:else}
  {#if result.soundingKey || capo}
    <p class="keyline muted small">
      {#if result.soundingKey}Sounds in <strong>{result.soundingKey}</strong>{/if}
      {#if capo}· Capo {capo}{#if result.shapeKey} · play <strong>{result.shapeKey}</strong> shapes{/if}{/if}
    </p>
  {/if}
  <!-- ChordSheetJS escapes lyric and chord text when building this HTML. -->
  <div class="sheet">{@html result.html}</div>
{/if}

<style>
  .keyline { margin: 0 0 0.75rem; }
  .small { font-size: 0.85rem; }
  pre { white-space: pre-wrap; font-family: var(--mono); }
  .sheet { font-size: var(--chart-size); }
  .sheet :global(h1) { display: none; } /* title is already in the header */
  .sheet :global(h2) { font-size: 0.9em; color: var(--muted); font-weight: 500; margin: 0 0 1rem; }
  .sheet :global(.paragraph) { margin-bottom: 1.2em; }
  /* ChordSheetJS uses a .row class, which collides with the app's .row utility
     (align-items: center). Override so every column lines up on the top edge. */
  .sheet :global(.row) { display: flex; flex-wrap: wrap; gap: 0; align-items: flex-start; }
  .sheet :global(.column) { display: flex; flex-direction: column; }
  /* Padding on the chord only: words stay whole unless a chord is wider than its syllable. */
  .sheet :global(.chord) { color: var(--accent); font-weight: 700; height: 1.45em; line-height: 1.45; white-space: pre; padding-right: 0.45em; }
  .sheet :global(.lyrics) { white-space: pre; line-height: 1.45; min-height: 1.45em; }
  .sheet :global(.label), .sheet :global(.comment) { color: var(--muted); font-style: italic; margin: 0.4em 0; }
  .sheet :global(.chorus) { border-left: 3px solid var(--gold); padding-left: 0.75em; }
</style>
