import { describe, it, expect } from 'vitest';
import { pickMimeType, extForMime, processingStatus, constraintsFor, formatBytes } from '../src/lib/media/recorder';

describe('pickMimeType', () => {
  it('prefers MP4 when supported', () => {
    expect(pickMimeType('audio', () => true)).toBe('audio/mp4;codecs=mp4a.40.2');
    expect(pickMimeType('video', () => true)).toMatch(/^video\/mp4/);
  });
  it('falls back to WebM', () => {
    const webmOnly = (t: string) => t.includes('webm');
    expect(pickMimeType('audio', webmOnly)).toBe('audio/webm;codecs=opus');
    expect(pickMimeType('video', webmOnly)).toBe('video/webm;codecs=vp9,opus');
  });
  it('returns null when nothing is supported', () => {
    expect(pickMimeType('audio', () => false)).toBeNull();
  });
});

describe('extForMime', () => {
  it('maps container types to extensions', () => {
    expect(extForMime('audio/mp4;codecs=mp4a.40.2')).toBe('m4a');
    expect(extForMime('video/mp4')).toBe('mp4');
    expect(extForMime('audio/webm;codecs=opus')).toBe('webm');
    expect(extForMime('application/x-foo')).toBe('bin');
  });
});

describe('processingStatus', () => {
  it('confirms all processing off', () => {
    expect(processingStatus({ echoCancellation: false, noiseSuppression: false, autoGainControl: false })).toEqual({ off: true, on: [] });
  });
  it('names what is still on', () => {
    const s = processingStatus({ echoCancellation: false, noiseSuppression: true, autoGainControl: true });
    expect(s.off).toBe(false);
    expect(s.on).toEqual(['noise suppression', 'auto gain']);
  });
  it('is unknown when the browser does not report', () => {
    expect(processingStatus({ echoCancellation: false })).toEqual({ off: null, on: [] });
  });
});

describe('constraintsFor', () => {
  it('always turns processing off and only asks for video when needed', () => {
    const a = constraintsFor('audio');
    expect(a.video).toBe(false);
    expect(a.audio).toMatchObject({ echoCancellation: false, noiseSuppression: false, autoGainControl: false });
    expect(constraintsFor('video', 'environment').video).toMatchObject({ facingMode: 'environment' });
  });
});

describe('formatBytes', () => {
  it('formats sizes', () => {
    expect(formatBytes(500)).toBe('500 B');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});
