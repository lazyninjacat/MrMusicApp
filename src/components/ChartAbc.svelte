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

  // A staff line starts a new part if it opens with a start-repeat, follows a line
  // that ended with a repeat/double bar, or carries a P: part label.
  type El = { el_type?: string; type?: string };
  function partStartLines(tune: TuneObject): number[] {
    const music = (tune.lines as unknown as { staff?: { voices?: El[][] }[] }[]).filter((l) => l.staff?.length);
    const starts: number[] = [];
    music.forEach((line, i) => {
      const voice = line.staff?.[0]?.voices?.[0] ?? [];
      const prev = music[i - 1]?.staff?.[0]?.voices?.[0] ?? [];
      const firstBar = voice.find((e) => e.el_type === 'bar' || e.el_type === 'note');
      const lastPrev = [...prev].reverse().find((e) => e.el_type === 'bar');
      const opens = firstBar?.el_type === 'bar' && /left_repeat|dbl_repeat/.test(firstBar.type ?? '');
      const prevClosed = !!lastPrev && /right_repeat|dbl_repeat|thin_thick|thick_thin|bar_thin_thin/.test(lastPrev.type ?? '');
      const labelled = voice.some((e) => e.el_type === 'part');
      // Wrapped lines often don't break at part boundaries: a ":| |:" or "||" in the
      // middle of this line means a part starts on it.
      const firstNote = voice.findIndex((e) => e.el_type === 'note');
      const lastNote = voice.length - 1 - [...voice].reverse().findIndex((e) => e.el_type === 'note');
      const midBoundary = voice.some(
        (e, idx) =>
          e.el_type === 'bar' && idx > firstNote && idx < lastNote &&
          /repeat|thin_thick|thick_thin|thin_thin/.test(e.type ?? '')
      );
      if (i === 0 || opens || prevClosed || labelled || midBoundary) starts.push(i);
    });
    // Couldn't find parts? Step one staff line at a time instead.
    return starts.length > 1 ? starts : music.map((_, i) => i);
  }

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
      // Mark which rendered staff lines start a part (A part, B part...) for step mode.
      paper.dataset.partLines = visual ? partStartLines(visual).join(',') : '';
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
