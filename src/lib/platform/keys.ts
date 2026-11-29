// Bluetooth page-turner pedals present as keyboards. Most send PageDown/PageUp or
// arrow keys, some send Space/Enter. The mapping is configurable in Settings.
export type PedalAction = 'toggle' | 'next' | 'prev' | 'faster' | 'slower';

export type KeyMap = Record<PedalAction, string[]>;

export const DEFAULT_KEYMAP: KeyMap = {
  toggle: [' ', 'Enter', 'MediaPlayPause'],
  next: ['PageDown', 'ArrowRight', 'ArrowDown'],
  prev: ['PageUp', 'ArrowLeft', 'ArrowUp'],
  faster: ['+', '='],
  slower: ['-', '_']
};

export const ACTION_LABELS: Record<PedalAction, string> = {
  toggle: 'Start / pause',
  next: 'Next (step forward)',
  prev: 'Back (step back)',
  faster: 'Scroll faster',
  slower: 'Scroll slower'
};

export function actionFor(e: KeyboardEvent, map: KeyMap): PedalAction | null {
  // Don't steal keys while the user is typing in a field.
  const t = e.target as HTMLElement | null;
  if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return null;
  for (const [action, keys] of Object.entries(map) as [PedalAction, string[]][]) {
    if (keys.includes(e.key)) return action;
  }
  return null;
}

export function keyLabel(k: string): string {
  return k === ' ' ? 'Space' : k;
}
