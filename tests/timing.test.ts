import { describe, it, expect } from 'vitest';
import { beatsPerBar, countAbcBars, estimateAbc, estimateChordPro, formatDuration } from '../src/lib/music/timing';

const REEL = `X:1
T:Practice Reel
R:reel
M:4/4
L:1/8
K:D
|:A|dAFA DFAd|fdcd edcB|AFdF AFdF|GBAG FDD:|
|:g|fdad fdad|gebe gebe|fdad fdce|dBAF ADD:|`;

describe('beatsPerBar', () => {
  it('handles simple, compound and felt-in-two metres', () => {
    expect(beatsPerBar('3/4')).toBe(3);
    expect(beatsPerBar('6/8')).toBe(2);
    expect(beatsPerBar('9/8')).toBe(3);
    expect(beatsPerBar('12/8')).toBe(4);
    expect(beatsPerBar('3/8')).toBe(3);
    expect(beatsPerBar('4/4', 'reel')).toBe(2);
    expect(beatsPerBar('4/4')).toBe(4);
    expect(beatsPerBar('C|')).toBe(2);
  });
});

describe('countAbcBars', () => {
  it('doubles repeated parts (pickups count as a bar, which is close enough)', () => {
    // Each part: pickup + 4 bars, repeated -> (1 + 4) * 2 = 10 per part.
    expect(countAbcBars(REEL)).toBe(20);
  });
  it('counts unrepeated bars once', () => {
    expect(countAbcBars('X:1\nK:G\nGABc|dedB|GABc|d4|]')).toBe(4);
  });
  it('ignores chord symbols, decorations and inline fields', () => {
    expect(countAbcBars('X:1\nK:G\n"G"GABc|!trill!dedB|[K:D]DEFG|]')).toBe(3);
  });
});

describe('estimates', () => {
  it('reel at session tempo is about 20 seconds per time through', () => {
    const e = estimateAbc(REEL);
    expect(e.bpm).toBe(112);
    expect(e.seconds).toBeGreaterThan(18);
    expect(e.seconds).toBeLessThan(24);
  });
  it('piece tempo overrides the type default', () => {
    expect(estimateAbc(REEL, 56).seconds).toBeCloseTo(estimateAbc(REEL).seconds * 2, 0);
  });
  it('song estimate scales with tempo and length', () => {
    const song = '{tempo: 120}\n[G]One line [C]here\n[D]Two line [G]here\nPlain words';
    const e = estimateChordPro(song);
    expect(e.bpm).toBe(120);
    // 2 + 2 + 2 = 6 bars of 4 beats at 120 = 12 s
    expect(e.seconds).toBeCloseTo(12, 0);
  });
  it('formats durations', () => {
    expect(formatDuration(65)).toBe('1:05');
  });
});
