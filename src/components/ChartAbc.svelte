<script lang="ts">
  import abcjs, { type TuneObject, type SynthObjectController, type NoteTimingEvent } from 'abcjs';
  import 'abcjs/abcjs-audio.css';
  import { ensureAbcHeaders } from '../lib/music/abc';
  import { prefs } from '../lib/prefs.svelte';

  let {
    abc,
    title = '',
    transpose = 0,
    instrument = 'fiddle'
  }: { abc: string; title?: string; transpose?: number; instrument?: string } = $props();

  let paper: HTMLDivElement | undefined = $state();
  let audio: HTMLDivElement | undefined = $state();
  let error = $state('');
  let synthCtl: SynthObjectController | null = null;
  const audioOk = abcjs.synth.supportsAudio();

  // General MIDI programs: 40 violin, 25 steel guitar, 0 piano.
  const PROGRAM: Record<string, number> = { fiddle: 40, guitar: 25, piano: 0 };

  // Highlight the notes being played so you can follow along on the page.
  const cursor = {
    onEvent(ev: NoteTimingEvent) {
      paper?.querySelectorAll('.abc-playing').forEach((el) => el.classList.remove('abc-playing'));
      ev.elements?.forEach((group) => group.forEach((el) => el.classList.add('abc-playing')));
    },
    onFinished() {
      paper?.querySelectorAll('.abc-playing').forEach((el) => el.classList.remove('abc-playing'));
    }
  };

  $effect(() => {
    if (!paper) return;
    const large = prefs.largeType;
    const source = ensureAbcHeaders(abc, title);
    let visual: TuneObject | undefined;
    try {
      const tunes = abcjs.renderAbc(paper, source, {
        responsive: 'resize',
        add_classes: true,
        visualTranspose: transpose,
        paddingbottom: 10,
        // Fewer bars per line in large-type mode means bigger notes on a phone.
        wrap: { minSpacing: 1.8, maxSpacing: 2.7, preferredMeasuresPerLine: large ? 2 : 4 },
        staffwidth: large ? 420 : 740
      });
      visual = tunes[0];
      const warnings = visual?.warnings ?? [];
      error = warnings.length ? `The notation has ${warnings.length} problem(s); it may not display exactly as written.` : '';
    } catch (e) {
      error = 'Could not read this ABC: ' + (e as Error).message;
      return;
    }

    if (audioOk && audio && visual) {
      if (!synthCtl) {
        synthCtl = new abcjs.synth.SynthController();
        synthCtl.load(audio, cursor, {
          displayLoop: true,
          displayRestart: true,
          displayPlay: true,
          displayProgress: true,
          displayWarp: true
        });
      }
      void synthCtl
        .setTune(visual, false, { program: PROGRAM[instrument] ?? 40, midiTranspose: transpose })
        .catch((e: Error) => (error = 'Playback unavailable: ' + e.message));
    }
  });

  $effect(() => () => synthCtl?.pause());
</script>

{#if error}<p class="banner warn small">{error}</p>{/if}
{#if audioOk}
  <div class="player" bind:this={audio}></div>
  <p class="hint muted small">Use the % box in the player to slow down (e.g. 60%).</p>
{/if}
<div class="paper" bind:this={paper}></div>

<style>
  .paper { background: #fff; border-radius: 10px; padding: 0.25rem; color: #000; }
  .paper :global(.abc-playing) { fill: #c62828; }
  .player { margin-bottom: 0.25rem; }
  .player :global(.abcjs-inline-audio) { border-radius: 10px; }
  /* abcjs's tempo % box is too narrow for "100" by default. */
  .player :global(.abcjs-midi-tempo) { width: 3.6em; min-height: 0; padding: 2px 4px; color: #000; background: #fff; border-radius: 4px; }
  .hint { margin: 0 0 0.5rem; }
  .small { font-size: 0.85rem; }
</style>
