// Small ABC helpers that don't need abcjs (so they're cheap to run and easy to test).

export interface AbcMeta {
  title?: string;
  aliases: string[];
  key?: string;
  rhythm?: string;
  meter?: string;
  bpm?: number;
}

const field = (lines: string[], f: string) =>
  lines.filter((l) => l.startsWith(f + ':')).map((l) => l.slice(2).trim());

export function parseAbcMeta(abc: string): AbcMeta {
  // Only look at the header (up to and including the first K: line).
  const lines = abc.split(/\r?\n/).map((l) => l.trim());
  const kIdx = lines.findIndex((l) => l.startsWith('K:'));
  const header = kIdx >= 0 ? lines.slice(0, kIdx + 1) : lines;
  const titles = field(header, 'T');
  const q = field(header, 'Q')[0];
  return {
    title: titles[0],
    aliases: titles.slice(1),
    key: field(header, 'K')[0]?.split(/\s+/)[0],
    rhythm: field(header, 'R')[0]?.toLowerCase(),
    meter: field(header, 'M')[0],
    bpm: q ? parseTempo(q) : undefined
  };
}

/** "Q:1/4=120", "Q:120", "Q:3/8=100" -> beats per minute. */
export function parseTempo(q: string): number | undefined {
  const m = q.match(/(?:=\s*)?(\d{2,3})\s*$/);
  return m ? Number(m[1]) : undefined;
}

/** Make sure the tune has the minimal headers abcjs needs. */
export function ensureAbcHeaders(abc: string, title?: string): string {
  let out = abc.trim();
  if (!/^X:/m.test(out)) out = 'X:1\n' + out;
  if (!/^T:/m.test(out) && title) out = out.replace(/^(X:.*)$/m, `$1\nT:${title}`);
  return out;
}

/** Typical session tempos (BPM, counting the main beat) by tune type. */
export const TYPICAL_BPM: Record<string, number> = {
  reel: 110,
  jig: 115,
  'slip jig': 120,
  hornpipe: 90,
  polka: 130,
  slide: 130,
  waltz: 120,
  strathspey: 70,
  march: 100,
  mazurka: 120,
  barndance: 100
};
