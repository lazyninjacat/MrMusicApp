import { describe, it, expect } from 'vitest';
import { detectFormat, isChordLine } from '../src/lib/music/detect';
import { parseAbcMeta, parseTempo, ensureAbcHeaders } from '../src/lib/music/abc';
import { renderChordPro, chordProMeta, chordsOverWordsToChordPro } from '../src/lib/music/chordpro';

const ABC = `X:1
T:The Silver Spear
T:Silver Spire
R:reel
M:4/4
L:1/8
Q:1/4=110
K:D
|:FA (3AAA BAFA|dfed BddB|]`;

const CHORDPRO = `{title: Wild Mountain Thyme}
{key: G}
{tempo: 96}
[G]Oh the summer [C]time is [G]coming`;

const UG = `Verse 1
G         C        G
Oh the summer time is coming
      Em        C       D
And the trees are sweetly blooming`;

describe('detectFormat', () => {
  it('detects ABC', () => expect(detectFormat(ABC)).toBe('abc'));
  it('detects ChordPro', () => expect(detectFormat(CHORDPRO)).toBe('chordpro'));
  it('detects chords over words', () => expect(detectFormat(UG)).toBe('chords-over-words'));
  it('detects plain notes', () => expect(detectFormat('Learned from Mary at the Tuesday session')).toBe('plain'));
  it('detects empty', () => expect(detectFormat('  \n ')).toBe('empty'));
  it('chord lines', () => {
    expect(isChordLine('G   C/B  Am7  D7sus4')).toBe(true);
    expect(isChordLine('| G . . . | C . D . |')).toBe(true);
    expect(isChordLine('And the trees are blooming')).toBe(false);
    expect(isChordLine('A man walked in')).toBe(false);
  });
});

describe('ABC meta', () => {
  it('reads header fields', () => {
    const m = parseAbcMeta(ABC);
    expect(m).toMatchObject({ title: 'The Silver Spear', aliases: ['Silver Spire'], key: 'D', rhythm: 'reel', bpm: 110 });
  });
  it('parses tempo forms', () => {
    expect(parseTempo('1/4=120')).toBe(120);
    expect(parseTempo('100')).toBe(100);
    expect(parseTempo('3/8=96')).toBe(96);
  });
  it('adds missing X: and T:', () => {
    const out = ensureAbcHeaders('K:G\nGABc', 'Untitled reel');
    expect(out.startsWith('X:1\nT:Untitled reel\nK:G')).toBe(true);
  });
});

describe('ChordPro', () => {
  it('reads metadata', () => {
    expect(chordProMeta(CHORDPRO)).toMatchObject({ title: 'Wild Mountain Thyme', key: 'G', bpm: 96 });
  });
  it('transposes up a tone', () => {
    const r = renderChordPro(CHORDPRO, { transpose: 2, capo: 0 });
    expect(r.html).toContain('>A<');
    expect(r.html).toContain('>D<');
    expect(r.soundingKey).toBe('A');
  });
  it('capo 2 in A shows G shapes', () => {
    const r = renderChordPro(CHORDPRO, { transpose: 2, capo: 2 });
    expect(r.html).toContain('>G<');
    expect(r.html).not.toContain('>A<');
    expect(r.soundingKey).toBe('A');
    expect(r.shapeKey).toBe('G');
  });
  it('transpose round trip returns the original chords', () => {
    const a = renderChordPro(CHORDPRO, { transpose: 0, capo: 0 }).html;
    const b = renderChordPro(CHORDPRO, { transpose: 12, capo: 0 }).html;
    expect(b).toBe(a);
  });
  it('chart written for capo 2: shows the written shapes, sounds 2 higher', () => {
    const chart = '{key: D}\n{capo: 2}\n[D]Walking [G]down';
    const asWritten = renderChordPro(chart, { transpose: 0, capo: 2 });
    expect(asWritten.html).toContain('>D<');
    expect(asWritten.html).toContain('>G<');
    expect(asWritten.soundingKey).toBe('E');
    expect(asWritten.shapeKey).toBe('D');
    const noCapo = renderChordPro(chart, { transpose: 0, capo: 0 });
    expect(noCapo.html).toContain('>E<');
    expect(noCapo.html).toContain('>A<');
    expect(noCapo.soundingKey).toBe('E');
  });
  it('converts chords over words to ChordPro', () => {
    const out = chordsOverWordsToChordPro(UG, 'Wild Mountain Thyme');
    expect(out).toContain('{title: Wild Mountain Thyme}');
    expect(out).toMatch(/\[G\]Oh the/);
    expect(out).toMatch(/\[Em\]/);
  });
});
