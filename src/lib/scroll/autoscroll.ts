// Auto-scroll engine. A "reading line" sits a third of the way down the screen and
// moves through the content at the piece's pace: progress p (0..1) maps to a point
// in the content, and the page scrolls so that point stays on the reading line.
// The first lines are read before any scrolling starts, which is what you want
// when starting a tune.

export interface ScrollGeometry {
  /** Document y of the top of the content, and its height. */
  top: number;
  height: number;
  /** Where the reading line sits in the viewport (px from the top). */
  readingLine: number;
  /** Largest valid scrollY. */
  maxScroll: number;
}

/** Target scrollY for progress p. */
export function scrollForProgress(p: number, g: ScrollGeometry): number {
  const y = g.top + p * g.height - g.readingLine;
  return Math.max(0, Math.min(g.maxScroll, y));
}

/** Inverse: progress implied by a scroll position (used after a manual scroll). */
export function progressForScroll(scrollY: number, g: ScrollGeometry): number {
  if (g.height <= 0) return 0;
  return Math.max(0, Math.min(1, (scrollY + g.readingLine - g.top) / g.height));
}

export interface AutoScrollerOptions {
  content: () => HTMLElement | null | undefined;
  /** Seconds for one pass at multiplier 1. */
  duration: () => number;
  multiplier: () => number;
  /** Fraction of the viewport height for the reading line. */
  readingFraction?: number;
  onChange?: (state: { playing: boolean; ended: boolean; progress: number }) => void;
}

export class AutoScroller {
  playing = false;
  ended = false;
  progress = 0;
  private raf = 0;
  private lastT = 0;
  private lastSet = -1;
  private opts: AutoScrollerOptions;

  constructor(opts: AutoScrollerOptions) {
    this.opts = opts;
  }

  private geometry(): ScrollGeometry | null {
    const el = this.opts.content();
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return {
      top: rect.top + window.scrollY,
      height: rect.height,
      readingLine: window.innerHeight * (this.opts.readingFraction ?? 0.33),
      maxScroll: Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
    };
  }

  private emit() {
    this.opts.onChange?.({ playing: this.playing, ended: this.ended, progress: this.progress });
  }

  start() {
    const g = this.geometry();
    if (!g) return;
    // At the very top, begin from the first line; otherwise carry on from where the
    // reading line currently is (e.g. after the player scrolled to the B part).
    this.progress = window.scrollY < 4 || this.ended ? 0 : progressForScroll(window.scrollY, g);
    if (this.ended) window.scrollTo(0, 0);
    this.ended = false;
    this.playing = true;
    this.lastT = performance.now();
    this.lastSet = window.scrollY;
    this.emit();
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.tick);
  }

  pause() {
    this.playing = false;
    cancelAnimationFrame(this.raf);
    this.emit();
  }

  toggle() {
    if (this.playing) this.pause();
    else this.start();
  }

  /** Jump back to the top, stopped. */
  reset() {
    this.pause();
    this.progress = 0;
    this.ended = false;
    window.scrollTo({ top: 0 });
    this.emit();
  }

  private tick = (t: number) => {
    if (!this.playing) return;
    const g = this.geometry();
    if (!g) return;
    // The player scrolled by hand (or a pedal page-turn happened): follow them.
    if (Math.abs(window.scrollY - this.lastSet) > 4) {
      this.progress = progressForScroll(window.scrollY, g);
    }
    const dt = Math.min(0.25, (t - this.lastT) / 1000); // clamp after tab switches
    this.lastT = t;
    const dur = Math.max(1, this.opts.duration());
    this.progress = Math.min(1, this.progress + (dt / dur) * this.opts.multiplier());
    const y = scrollForProgress(this.progress, g);
    window.scrollTo(0, y);
    this.lastSet = window.scrollY;
    if (this.progress >= 1 || (y >= g.maxScroll && g.maxScroll > 0 && this.progress > 0.05)) {
      this.playing = false;
      this.ended = true;
      this.emit();
      return;
    }
    this.raf = requestAnimationFrame(this.tick);
  };

  destroy() {
    cancelAnimationFrame(this.raf);
    this.playing = false;
  }
}

/**
 * Step mode: scroll so the next/previous target (document y of a part, verse or
 * staff line) sits just below the sticky header.
 */
export function stepTo(targets: number[], dir: 1 | -1, headerOffset: number): boolean {
  if (!targets.length) return false;
  const current = window.scrollY + headerOffset;
  const sorted = [...targets].sort((a, b) => a - b);
  const next =
    dir === 1
      ? sorted.find((y) => y > current + 8)
      : [...sorted].reverse().find((y) => y < current - 8);
  if (next === undefined) {
    if (dir === -1) window.scrollTo({ top: 0, behavior: 'smooth' });
    return dir === -1;
  }
  window.scrollTo({ top: Math.max(0, next - headerOffset), behavior: 'smooth' });
  return true;
}
