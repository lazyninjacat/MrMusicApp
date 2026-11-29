// Recording takes. Audio processing (echo cancellation, noise suppression, auto
// gain) is turned off: it's tuned for speech and mangles a fiddle's tone and
// dynamics. Chunks stream straight to OPFS so long takes never sit in memory.
import { openMediaWriter, writeMedia, deleteMedia } from './opfs';

export type TakeKind = 'audio' | 'video';

// MP4 first: it plays, seeks and shares everywhere. WebM is Chrome's fallback.
const PREFERRED: Record<TakeKind, string[]> = {
  audio: ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'],
  video: [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm'
  ]
};

export function pickMimeType(kind: TakeKind, isSupported: (t: string) => boolean): string | null {
  return PREFERRED[kind].find((t) => isSupported(t)) ?? null;
}

export function extForMime(mime: string): string {
  const base = mime.split(';')[0].trim().toLowerCase();
  if (base.endsWith('/mp4')) return base.startsWith('audio') ? 'm4a' : 'mp4';
  if (base.endsWith('/webm')) return 'webm';
  if (base.endsWith('/ogg')) return 'ogg';
  return 'bin';
}

export const AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false
};

export type FacingMode = 'user' | 'environment';

export function constraintsFor(kind: TakeKind, facing: FacingMode = 'user'): MediaStreamConstraints {
  return {
    audio: { ...AUDIO_CONSTRAINTS },
    video:
      kind === 'video'
        ? { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }
        : false
  };
}

export interface ProcessingStatus {
  /** true: all three confirmed off. false: at least one is on. null: the browser didn't say. */
  off: boolean | null;
  on: string[];
}

/** Checks what Chrome actually applied: constraints are requests, not guarantees. */
export function processingStatus(settings: MediaTrackSettings): ProcessingStatus {
  const keys = ['echoCancellation', 'noiseSuppression', 'autoGainControl'] as const;
  const labels = { echoCancellation: 'echo cancellation', noiseSuppression: 'noise suppression', autoGainControl: 'auto gain' };
  const on = keys.filter((k) => settings[k] === true).map((k) => labels[k]);
  if (on.length) return { off: false, on };
  const known = keys.every((k) => settings[k] === false);
  return { off: known ? true : null, on };
}

export interface RecordingResult {
  file: string;
  mimeType: string;
  sizeBytes: number;
  durationMs: number;
}

/**
 * One recording from a live stream. Writes go through a promise chain so chunks
 * land in order; the file only becomes visible in OPFS once stop() closes it.
 */
export class TakeRecorder {
  private rec: MediaRecorder;
  private writer: FileSystemWritableFileStream | null = null;
  private memory: Blob[] = []; // fallback where streaming writes aren't available
  private chain: Promise<void> = Promise.resolve();
  private size = 0;
  private startedAt = 0;
  private pausedTotal = 0;
  private pausedAt = 0;
  private error: unknown = null;

  private constructor(
    private stream: MediaStream,
    readonly mimeType: string,
    readonly file: string
  ) {
    const video = stream.getVideoTracks().length > 0;
    this.rec = new MediaRecorder(stream, {
      mimeType,
      audioBitsPerSecond: 160_000,
      ...(video ? { videoBitsPerSecond: 2_500_000 } : {})
    });
    this.rec.ondataavailable = (e) => {
      if (!e.data.size) return;
      this.size += e.data.size;
      this.chain = this.chain.then(async () => {
        if (this.writer) await this.writer.write(e.data);
        else this.memory.push(e.data);
      }).catch((err) => {
        this.error = err;
      });
    };
  }

  static async start(stream: MediaStream, kind: TakeKind, id: string): Promise<TakeRecorder> {
    const mime = pickMimeType(kind, (t) => MediaRecorder.isTypeSupported(t));
    if (!mime) throw new Error(`This browser can't record ${kind}.`);
    const r = new TakeRecorder(stream, mime, `${id}.${extForMime(mime)}`);
    try {
      r.writer = await openMediaWriter(r.file);
    } catch {
      r.writer = null;
    }
    r.startedAt = performance.now();
    r.rec.start(1000);
    return r;
  }

  get state() {
    return this.rec.state;
  }

  elapsedMs(): number {
    if (!this.startedAt) return 0;
    const pausedNow = this.pausedAt ? performance.now() - this.pausedAt : 0;
    return performance.now() - this.startedAt - this.pausedTotal - pausedNow;
  }

  pause() {
    if (this.rec.state !== 'recording') return;
    this.rec.pause();
    this.pausedAt = performance.now();
  }

  resume() {
    if (this.rec.state !== 'paused') return;
    this.rec.resume();
    this.pausedTotal += performance.now() - this.pausedAt;
    this.pausedAt = 0;
  }

  async stop(): Promise<RecordingResult> {
    const durationMs = Math.round(this.elapsedMs());
    if (this.rec.state !== 'inactive') {
      const stopped = new Promise<void>((res) => this.rec.addEventListener('stop', () => res(), { once: true }));
      this.rec.stop();
      await stopped;
    }
    await this.chain;
    if (this.writer) await this.writer.close();
    else await writeMedia(this.file, new Blob(this.memory, { type: this.mimeType }));
    this.memory = [];
    if (this.error) throw this.error;
    return { file: this.file, mimeType: this.mimeType, sizeBytes: this.size, durationMs };
  }

  /** Stop and throw the recording away. */
  async cancel(): Promise<void> {
    if (this.rec.state !== 'inactive') this.rec.stop();
    try {
      await this.chain;
      await this.writer?.abort();
    } catch {
      /* nothing to keep */
    }
    this.memory = [];
    await deleteMedia(this.file);
  }
}

export function stopStream(stream: MediaStream | null | undefined) {
  stream?.getTracks().forEach((t) => t.stop());
}

/** Plain-language reason for a getUserMedia failure. */
export function mediaErrorMessage(err: unknown, kind: TakeKind): string {
  const name = (err as { name?: string })?.name;
  const what = kind === 'video' ? 'camera and microphone' : 'microphone';
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return `Permission to use the ${what} was refused. Allow it in the site settings (the icon left of the address), then try again.`;
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return `No ${what} found.`;
  if (name === 'NotReadableError') return `The ${what} is in use by another app.`;
  return (err as Error)?.message || `Couldn't start the ${what}.`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}
