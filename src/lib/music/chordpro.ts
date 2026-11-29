import { ChordProParser, ChordsOverWordsParser, ChordProFormatter, HtmlDivFormatter, type Song } from 'chordsheetjs';

export function parseChordPro(text: string): Song {
  return new ChordProParser().parse(text);
}

/** Convert "chords over lyrics" text (UG style) into ChordPro. */
export function chordsOverWordsToChordPro(text: string, title?: string): string {
  const song = new ChordsOverWordsParser().parse(text);
  let out = new ChordProFormatter().format(song).trim();
  if (title && !/\{(title|t):/i.test(out)) out = `{title: ${title}}\n` + out;
  return out;
}

export interface ChordProMeta {
  title?: string;
  artist?: string;
  key?: string;
  capo?: number;
  bpm?: number;
}

export function chordProMeta(text: string): ChordProMeta {
  try {
    const song = parseChordPro(text);
    const one = (v: string | string[] | null | undefined) => (Array.isArray(v) ? v[0] : v) ?? undefined;
    const tempo = Number(one(song.getMetadata().get('tempo')));
    const capo = Number(one(song.capo));
    return {
      title: one(song.title),
      artist: one(song.getMetadata().get('artist')),
      key: one(song.key),
      capo: Number.isFinite(capo) && capo > 0 ? capo : undefined,
      bpm: Number.isFinite(tempo) && tempo > 0 ? tempo : undefined
    };
  } catch {
    return {};
  }
}

export interface RenderOptions {
  /** Semitones to move the sounding key (+2 = up a tone). */
  transpose: number;
  /** Capo fret. Chord shapes are shown relative to the capo. */
  capo: number;
}

export interface Rendered {
  html: string;
  soundingKey?: string;
  shapeKey?: string;
}

/** The capo the chart was written for, from its {capo: N} directive (0 if none). */
export function writtenCapo(song: Song): number {
  const raw = Array.isArray(song.capo) ? song.capo[0] : song.capo;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// Charts (ChordPro {capo:}, Ultimate Guitar "Capo 2") write chords as the shapes
// you play with that capo on. So:
//   sounding = written + writtenCapo + transpose
//   shapes   = sounding - myCapo = written + transpose - (myCapo - writtenCapo)
// e.g. written D shapes, capo 2 -> sounds in E. Set my capo to 0 -> play E shapes.
export function renderChordPro(text: string, opts: RenderOptions): Rendered {
  const song = parseChordPro(text);
  const wc = writtenCapo(song);
  const shapesDelta = opts.transpose - (opts.capo - wc);
  const shapes = song.transpose(shapesDelta);
  const html = new HtmlDivFormatter().format(shapes);
  const writtenKey = song.key ?? undefined;
  const soundDelta = wc + opts.transpose;
  return {
    html,
    soundingKey: writtenKey ? (soundDelta ? song.transpose(soundDelta).key ?? writtenKey : writtenKey) : undefined,
    shapeKey: writtenKey && opts.capo ? (shapesDelta ? shapes.key ?? undefined : writtenKey) : undefined
  };
}
