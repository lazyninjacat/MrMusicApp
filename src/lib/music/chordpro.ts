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

// The key a song sounds in moves with `transpose`. With a capo on fret N, the
// player fingers shapes N semitones lower than what sounds, so shapes move by
// (transpose - capo).
export function renderChordPro(text: string, opts: RenderOptions): Rendered {
  const song = parseChordPro(text);
  const shapes = song.transpose(opts.transpose - opts.capo);
  const html = new HtmlDivFormatter().format(shapes);
  const baseKey = song.key ?? undefined;
  return {
    html,
    soundingKey: baseKey ? (opts.transpose ? song.transpose(opts.transpose).key ?? baseKey : baseKey) : undefined,
    shapeKey: baseKey && opts.capo ? shapes.key ?? undefined : undefined
  };
}
