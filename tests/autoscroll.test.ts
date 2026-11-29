import { describe, it, expect } from 'vitest';
import { scrollForProgress, progressForScroll } from '../src/lib/scroll/autoscroll';

const g = { top: 200, height: 2000, readingLine: 300, maxScroll: 1500 };

describe('auto-scroll geometry', () => {
  it('does not scroll until the reading point passes the reading line', () => {
    expect(scrollForProgress(0, g)).toBe(0);
    expect(scrollForProgress(0.05, g)).toBe(0); // 200 + 100 - 300 = 0
  });
  it('scrolls linearly after that and clamps at the bottom', () => {
    expect(scrollForProgress(0.5, g)).toBe(900);
    expect(scrollForProgress(1, g)).toBe(1500);
  });
  it('progressForScroll inverts scrollForProgress in the scrolling range', () => {
    for (const p of [0.2, 0.5, 0.7]) expect(progressForScroll(scrollForProgress(p, g), g)).toBeCloseTo(p, 5);
  });
  it('clamps progress to 0..1', () => {
    expect(progressForScroll(-500, g)).toBe(0);
    expect(progressForScroll(99999, g)).toBe(1);
  });
});
