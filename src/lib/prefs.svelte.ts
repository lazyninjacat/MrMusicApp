// Per-device UI preferences. Kept in localStorage (not the DB) because they describe
// this screen, not the music: a tablet on a stand may want large type, the phone not.
import { DEFAULT_KEYMAP, type KeyMap } from './platform/keys';

export type Theme = 'system' | 'light' | 'dark';

interface Prefs {
  theme: Theme;
  largeType: boolean;
  keymap: KeyMap;
  lastInstrument: string;
  recordKind: 'audio' | 'video';
  framingGuide: boolean;
  dndReminder: boolean;
}

const DEFAULTS: Prefs = {
  theme: 'system',
  largeType: false,
  keymap: DEFAULT_KEYMAP,
  lastInstrument: 'fiddle',
  recordKind: 'audio',
  framingGuide: true,
  dndReminder: true
};

const KEY = 'practice.prefs';

function load(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {
    /* storage unavailable */
  }
  return { ...DEFAULTS };
}

export const prefs = $state<Prefs>(load());

export function savePrefs() {
  try {
    localStorage.setItem(KEY, JSON.stringify($state.snapshot(prefs)));
  } catch {
    /* ignore */
  }
}

export function applyPrefsToDocument() {
  const root = document.documentElement;
  if (prefs.theme === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', prefs.theme);
  root.classList.toggle('large-type', prefs.largeType);
}
