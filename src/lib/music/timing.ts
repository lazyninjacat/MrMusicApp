// Estimate how long one play-through of a piece takes, to time auto-scroll.
// These are deliberately rough: the player nudges the speed and it's remembered
// per piece, so the estimate only needs to land in the right neighbourhood.

import { parseAbcMeta, parseTempo } from './abc';

/** Main beats per bar, in the unit session tempos are usually quoted in. */
export function beatsPerBar(meter: string | undefined, rhythm?: string): number {
  const m = (meter ?? '4/4').trim();
  if (m === 'C') return rhythm && /reel|hornpipe|barndance/.test(rhythm) ? 2 : 4;
  if (m === 'C|') return 2;
  const [num, den] = m.split('/').map(Number);
  if (!num || !den) return 4;
  // Compound metres are felt in dotted beats: 6/8 = 2, 9/8 = 3, 12/8 = 4.
  if (den === 8 && num % 3 === 0 && num > 3) return num / 3;
  // Reels and hornpipes written in 4/4 are felt (and quoted) in 2.
  if (num === 4 && den === 4 && rhythm && /reel|hornpipe|barndance/.test(rhythm)) return 2;
  return num;
}

/** Typical session tempo in main beats per minute, by tune type. */
export const SESSION_BPM: Record<string, number> = {
  reel: 112,
  hornpipe: 80,
  barndance: 90,
  jig: 115,
  'slip jig': 120,
  slide: 130,
  polka: 130,
  waltz: 120,
  mazurka: 120,
  strathspey: 70,
  march: 100,
  air: 60
};

/**
 * Count bars as played: bars inside a repeated section count twice.
 * Handles |: :| :: and :|: ; first/second endings are treated loosely.
 */
export function countAbcBars(abc: string): number {
  const lines = abc.split(/\r?\n/);
  const kIdx = lines.findIndex((l) => /^K:/.test(l.trim()));
  const music = lines
    .slice(kIdx + 1)
    .filter((l) => !/^[A-Za-z]:/.test(l.trim()) && !/^%/.test(l.trim()))
    .join(' ')
    .replace(/%.*$/gm, '')
    .replace(/"[^"]*"/g, '') // chord symbols and annotations
    .replace(/![^!]*!/g, '') // decorations
    .replace(/\{[^}]*\}/g, ''); // grace notes

  const tokens = music.split(/(::|:\|:|:*\|+[\]:]*\d*|\[\|)/);
  let total = 0;
  let sectionBars = 0;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (i % 2 === 0) {
      // Bar contents: count only if it contains notes or rests.
      if (/[A-Ga-gz]/.test(t.replace(/\[[A-Za-z]:[^\]]*\]/g, ''))) {
        total++;
        sectionBars++;
      }
      continue;
    }
    const endRepeat = t.startsWith(':');
    const startRepeat = t.endsWith(':') || t === '::';
    if (endRepeat) {
      total += sectionBars; // play the section again
      sectionBars = 0;
    }
    if (startRepeat || /\|\]|\|\||\[\|/.test(t)) sectionBars = 0;
  }
  return total;
}

export interface Estimate {
  seconds: number;
  bpm: number;
  basis: string;
}

export function estimateAbc(abc: string, pieceBpm?: number, tuneType?: string): Estimate {
  const meta = parseAbcMeta(abc);
  const rhythm = (tuneType ?? meta.rhythm ?? '').toLowerCase();
  const bpb = beatsPerBar(meta.meter, rhythm);
  const bpm = pieceBpm || meta.bpm || SESSION_BPM[rhythm] || 100;
  const bars = Math.max(1, countAbcBars(abc));
  return { seconds: (bars * bpb * 60) / bpm, bpm, basis: `${bars} bars at ${bpm} bpm` };
}

/** ChordPro: count sung lines; a line with chords spans about one bar per chord (min 2). */
export function estimateChordPro(text: string, pieceBpm?: number): Estimate {
  const lines = text.split(/\r?\n/);
  const tempoLine = lines.find((l) => /^\s*\{tempo:/i.test(l));
  const timeLine = lines.find((l) => /^\s*\{time:/i.test(l));
  const bpm = pieceBpm || (tempoLine ? parseTempo(tempoLine.replace(/[{}]|tempo:/gi, '')) : undefined) || 100;
  const bpb = timeLine ? beatsPerBar(timeLine.replace(/[{}]|time:/gi, '').trim()) : 4;
  let bars = 0;
  for (const raw of lines) {
    const l = raw.trim();
    if (!l || l.startsWith('{') || l.startsWith('#')) continue;
    const chords = (l.match(/\[[^\]]+\]/g) ?? []).length;
    bars += Math.max(2, chords);
  }
  bars = Math.max(bars, 4);
  return { seconds: (bars * bpb * 60) / bpm, bpm, basis: `~${bars} bars at ${bpm} bpm` };
}

export function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
