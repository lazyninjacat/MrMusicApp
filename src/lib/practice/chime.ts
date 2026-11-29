// A soft two-note bell for block changes, synthesised with Web Audio so it needs
// no audio files and works offline. Browsers only allow audio after a user
// gesture, so unlockAudio() is called from the "Start" tap.

let ctx: AudioContext | null = null;

export function unlockAudio(): void {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    ctx = null;
  }
}

function bell(at: number, freq: number, c: AudioContext) {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(0.35, at + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 1.4);
  osc.connect(gain).connect(c.destination);
  osc.start(at);
  osc.stop(at + 1.5);
}

export function chime(): void {
  navigator.vibrate?.([180, 90, 180]);
  if (!ctx) unlockAudio();
  if (!ctx) return;
  if (ctx.state === 'suspended') void ctx.resume();
  const t = ctx.currentTime + 0.05;
  bell(t, 880, ctx); // A5
  bell(t + 0.28, 1318.5, ctx); // E6
}
