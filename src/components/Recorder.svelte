<script lang="ts">
  // App-wide recording sheet. Opened with openRecorder() from a chart, a session
  // or the Takes screen. Links the take to a piece and to the running session.
  import { onDestroy, untrack } from 'svelte';
  import { liveQuery } from 'dexie';
  import { db } from '../lib/db/schema';
  import { addTake, updateTake, deleteTake } from '../lib/db/repo';
  import type { Take } from '../lib/db/types';
  import { recorderUI } from '../lib/media/recorder-ui.svelte';
  import {
    TakeRecorder, constraintsFor, processingStatus, stopStream, mediaErrorMessage, formatBytes,
    type TakeKind, type FacingMode, type ProcessingStatus
  } from '../lib/media/recorder';
  import { opfsSupported } from '../lib/media/opfs';
  import { activeSession } from '../lib/practice/active.svelte';
  import { formatClock } from '../lib/practice/session';
  import { holdWakeLock } from '../lib/platform/wakelock';
  import { prefs, savePrefs } from '../lib/prefs.svelte';
  import PiecePicker from './PiecePicker.svelte';
  import TakePlayer from './TakePlayer.svelte';

  type Phase = 'closed' | 'starting' | 'ready' | 'recording' | 'paused' | 'saving' | 'done' | 'error';

  let phase = $state<Phase>('closed');
  let kind = $state<TakeKind>(prefs.recordKind);
  let facing = $state<FacingMode>('user');
  let stream = $state<MediaStream | null>(null);
  let rec: TakeRecorder | null = null;
  let error = $state('');
  let processing = $state<ProcessingStatus | null>(null);
  let elapsed = $state(0);
  let level = $state(0);
  let clipped = $state(false);
  let saved = $state<Take | null>(null);
  let pieceId = $state<string | undefined>();
  let pickerOpen = $state(false);
  let videoEl: HTMLVideoElement | undefined = $state();

  const piecesQ = liveQuery(() => db.pieces.toArray());
  let piece = $derived(($piecesQ ?? []).find((p) => p.id === pieceId));
  let session = $derived($activeSession ?? null);
  let instrument = $derived(session?.instrument ?? piece?.instruments[0] ?? prefs.lastInstrument);

  // Open / close in response to openRecorder().
  $effect(() => {
    const open = recorderUI.open;
    untrack(() => {
      if (open && phase === 'closed') {
        // Default piece: the one asked for, else the last one logged in this session.
        pieceId = recorderUI.pieceId ?? session?.pieces.at(-1)?.pieceId;
        saved = null;
        void acquire();
      } else if (!open && phase !== 'closed') teardown();
    });
  });

  $effect(() => {
    if (videoEl && stream) videoEl.srcObject = stream;
  });

  // ---- Stream and level meter ----
  let audioCtx: AudioContext | null = null;
  let raf = 0;
  let clipTimer: ReturnType<typeof setTimeout> | undefined;

  async function acquire() {
    phase = 'starting';
    error = '';
    releaseStream();
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      error = "This browser can't record.";
      phase = 'error';
      return;
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia(constraintsFor(kind, facing));
      if (!recorderUI.open) return stopStream(s); // closed while the prompt was up
      stream = s;
      const track = s.getAudioTracks()[0];
      processing = track ? processingStatus(track.getSettings()) : null;
      startMeter(s);
      phase = 'ready';
    } catch (e) {
      error = mediaErrorMessage(e, kind);
      phase = 'error';
    }
  }

  function startMeter(s: MediaStream) {
    try {
      audioCtx = new AudioContext();
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      audioCtx.createMediaStreamSource(s).connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      const tick = () => {
        analyser.getFloatTimeDomainData(buf);
        let peak = 0;
        for (const v of buf) peak = Math.max(peak, Math.abs(v));
        // Fast attack, slow release, so the bar is readable.
        level = Math.max(peak, level * 0.92);
        if (peak >= 0.99) {
          clipped = true;
          clearTimeout(clipTimer);
          clipTimer = setTimeout(() => (clipped = false), 1500);
        }
        raf = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      /* the meter is a nicety */
    }
  }

  function releaseStream() {
    cancelAnimationFrame(raf);
    void audioCtx?.close();
    audioCtx = null;
    stopStream(stream);
    stream = null;
    level = 0;
  }

  // ---- Recording ----
  let releaseWake: (() => void) | null = null;
  let ticker: ReturnType<typeof setInterval> | undefined;

  async function record() {
    if (!stream) return;
    error = '';
    try {
      rec = await TakeRecorder.start(stream, kind, crypto.randomUUID());
    } catch (e) {
      error = (e as Error).message;
      return;
    }
    releaseWake = holdWakeLock();
    elapsed = 0;
    ticker = setInterval(() => (elapsed = rec?.elapsedMs() ?? 0), 250);
    phase = 'recording';
  }

  function togglePause() {
    if (!rec) return;
    if (phase === 'recording') {
      rec.pause();
      phase = 'paused';
    } else {
      rec.resume();
      phase = 'recording';
    }
  }

  function stopTicking() {
    clearInterval(ticker);
    releaseWake?.();
    releaseWake = null;
  }

  async function stop() {
    if (!rec) return;
    const r = rec;
    rec = null;
    stopTicking();
    phase = 'saving';
    try {
      const result = await r.stop();
      releaseStream();
      saved = await addTake({
        ...result,
        kind,
        pieceId,
        sessionId: session?.id,
        instrument,
        starred: false,
        markers: [],
        processingOff: processing?.off ?? undefined
      });
      phase = 'done';
    } catch (e) {
      error = `Couldn't save the recording: ${(e as Error).message}`;
      phase = 'error';
    }
  }

  async function discardRecording() {
    if (!rec) return;
    const r = rec;
    rec = null;
    stopTicking();
    await r.cancel();
    phase = 'ready';
  }

  function teardown() {
    stopTicking();
    if (rec) void rec.cancel();
    rec = null;
    releaseStream();
    phase = 'closed';
  }

  function close() {
    if (phase === 'recording' || phase === 'paused' || phase === 'saving') return;
    recorderUI.open = false;
  }

  function setKind(k: TakeKind) {
    if (k === kind) return;
    kind = k;
    prefs.recordKind = k;
    savePrefs();
    void acquire();
  }

  function flip() {
    facing = facing === 'user' ? 'environment' : 'user';
    void acquire();
  }

  async function toggleStar() {
    if (!saved) return;
    const starred = !saved.starred;
    await updateTake(saved.id, { starred });
    saved = { ...saved, starred };
  }

  async function removeSaved() {
    if (!saved) return;
    await deleteTake(saved);
    saved = null;
    void acquire();
  }

  function again() {
    saved = null;
    void acquire();
  }

  function hideDnd() {
    prefs.dndReminder = false;
    savePrefs();
  }

  function toggleGuide() {
    prefs.framingGuide = !prefs.framingGuide;
    savePrefs();
  }

  function onKey(e: KeyboardEvent) {
    if (phase !== 'closed' && e.key === 'Escape') close();
  }

  onDestroy(teardown);

  let busy = $derived(phase === 'recording' || phase === 'paused' || phase === 'saving');
</script>

<svelte:window onkeydown={onKey} />

{#if recorderUI.open}
  <div class="sheet" role="dialog" aria-modal="true" aria-label="Record a take">
    <div class="inner stack">
      <header class="row">
        <h2 class="grow">{phase === 'done' ? 'Take saved' : 'Record a take'}</h2>
        <button class="ghost icon" onclick={close} disabled={busy} aria-label="Close">✕</button>
      </header>

      {#if phase !== 'done'}
        <div class="row link">
          <span class="muted small">For</span>
          <strong class="grow">{piece?.title ?? 'No piece'}</strong>
          <button class="ghost small" onclick={() => (pickerOpen = true)} disabled={busy}>Change</button>
          {#if pieceId}<button class="ghost small" onclick={() => (pieceId = undefined)} disabled={busy}>None</button>{/if}
        </div>
        {#if session}<div class="muted small">Part of the {session.instrument} session in progress.</div>{/if}

        <div class="row seg" role="group" aria-label="Recording type">
          <button class:on={kind === 'audio'} onclick={() => setKind('audio')} disabled={busy}>Audio</button>
          <button class:on={kind === 'video'} onclick={() => setKind('video')} disabled={busy}>Video</button>
        </div>
      {/if}

      {#if phase === 'error'}
        <p class="error">{error}</p>
        <button onclick={acquire}>Try again</button>
      {:else if phase === 'starting'}
        <p class="muted">Starting the {kind === 'video' ? 'camera' : 'microphone'}…</p>
      {:else if phase === 'done' && saved}
        <p class="muted small">
          {formatClock(saved.durationMs)} · {formatBytes(saved.sizeBytes)}{piece ? ` · ${piece.title}` : ''}
        </p>
        <TakePlayer take={saved} />
        <div class="row">
          <button onclick={toggleStar} aria-pressed={saved.starred}>{saved.starred ? '★ Starred' : '☆ Star'}</button>
          <button class="ghost danger-text" onclick={removeSaved}>Delete</button>
          <span class="grow"></span>
          <button onclick={again}>Record another</button>
          <button class="primary" onclick={close}>Done</button>
        </div>
      {:else}
        {#if kind === 'video'}
          <div class="preview">
            <!-- Live preview only: it's muted to avoid feedback. -->
            <video bind:this={videoEl} autoplay muted playsinline class:mirror={facing === 'user'}></video>
            {#if prefs.framingGuide}
              <div class="guide" aria-hidden="true">
                <span class="frame"></span>
                <span class="tip">Head, both hands and the whole instrument in frame</span>
              </div>
            {/if}
          </div>
          <div class="row">
            <button class="ghost small" onclick={flip} disabled={busy}>Switch camera</button>
            <label class="row chk small"><input type="checkbox" checked={prefs.framingGuide} onchange={toggleGuide} /> Framing guide</label>
          </div>
        {/if}

        <div class="meter" class:clip={clipped} aria-label="Input level">
          <span class="cover" style:width={`${100 - Math.min(100, level * 100)}%`}></span>
        </div>
        <div class="muted small">
          {clipped ? 'Too loud: move the phone further away.' : 'Play a few notes: the bar should stay out of the red.'}
        </div>

        {#if processing?.off === false}
          <p class="warn small">Chrome kept {processing.on.join(', ')} on, which can change your tone. Recording will still work.</p>
        {/if}
        {#if !opfsSupported()}
          <p class="warn small">This browser can't stream to storage, so long takes are held in memory.</p>
        {/if}

        {#if prefs.dndReminder && phase === 'ready'}
          <div class="tipcard small">
            Turn on <strong>Do Not Disturb</strong> so a notification doesn't interrupt the take.
            <button class="ghost small" onclick={hideDnd}>Don't remind me</button>
          </div>
        {/if}

        {#if error}<p class="error">{error}</p>{/if}

        <div class="controls">
          {#if phase === 'ready'}
            <button class="recbtn" onclick={record} aria-label="Start recording"><span class="dot"></span></button>
            <div class="muted small">Tap to record</div>
          {:else if phase === 'saving'}
            <p class="muted">Saving…</p>
          {:else}
            <div class="time" class:paused={phase === 'paused'}>{formatClock(elapsed)}</div>
            <div class="row center">
              <button onclick={discardRecording}>Discard</button>
              <button onclick={togglePause}>{phase === 'paused' ? '▶ Resume' : '❚❚ Pause'}</button>
              <button class="recbtn stopbtn" onclick={stop} aria-label="Stop and save"><span class="sq"></span></button>
            </div>
          {/if}
        </div>
      {/if}
    </div>
  </div>
  <PiecePicker bind:open={pickerOpen} {instrument} onpick={(p) => (pieceId = p.id)} />
{/if}

<style>
  .sheet {
    position: fixed; inset: 0; z-index: 40; background: var(--bg); overflow: auto;
    padding: max(12px, env(safe-area-inset-top)) 16px max(16px, env(safe-area-inset-bottom));
  }
  .inner { max-width: 560px; margin: 0 auto; }
  .small { font-size: 0.85rem; }
  .link { align-items: center; gap: 0.5rem; }
  .seg { gap: 0; }
  .seg button { flex: 1; border-radius: 0; }
  .seg button:first-child { border-radius: 10px 0 0 10px; }
  .seg button:last-child { border-radius: 0 10px 10px 0; border-left: none; }
  .seg button.on { background: var(--accent); color: var(--accent-text); border-color: var(--accent); }
  .preview { position: relative; background: #000; border-radius: 12px; overflow: hidden; aspect-ratio: 16 / 9; }
  .preview video { width: 100%; height: 100%; object-fit: contain; display: block; }
  .preview video.mirror { transform: scaleX(-1); }
  .guide { position: absolute; inset: 0; pointer-events: none; }
  .frame { position: absolute; inset: 8% 12%; border: 2px dashed rgb(255 255 255 / 0.6); border-radius: 10px; }
  .tip { position: absolute; left: 0; right: 0; bottom: 4px; text-align: center; color: #fff; font-size: 0.8rem; text-shadow: 0 1px 3px #000; }
  .chk { color: var(--text); align-items: center; }
  .chk input { width: auto; min-height: 0; }
  .meter {
    position: relative; height: 14px; border-radius: 7px; border: 1px solid var(--border); overflow: hidden;
    background: linear-gradient(90deg, var(--accent) 0 70%, var(--gold) 70% 90%, var(--danger) 90%);
  }
  /* Covers the unlit part, so the colours stay fixed along the track. */
  .cover { position: absolute; top: 0; right: 0; bottom: 0; background: var(--surface); }
  .meter.clip { border-color: var(--danger); }
  .warn { color: var(--gold); margin: 0; }
  .error { color: var(--danger); }
  .tipcard { border: 1px solid var(--border); border-radius: 10px; padding: 0.6rem 0.8rem; background: var(--surface); }
  .controls { display: flex; flex-direction: column; align-items: center; gap: 0.5rem; margin-top: 0.5rem; }
  .center { justify-content: center; align-items: center; gap: 0.75rem; }
  .recbtn {
    width: 84px; height: 84px; border-radius: 50%; padding: 0; border: 4px solid var(--border);
    background: var(--surface); display: grid; place-items: center;
  }
  .dot { width: 56px; height: 56px; border-radius: 50%; background: var(--danger); }
  .sq { width: 30px; height: 30px; border-radius: 6px; background: var(--danger); }
  .time { font-size: 2.6rem; font-weight: 700; font-variant-numeric: tabular-nums; color: var(--danger); }
  .time.paused { color: var(--muted); }
  .danger-text { color: var(--danger); }
</style>
