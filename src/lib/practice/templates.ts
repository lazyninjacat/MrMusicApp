import type { Instrument } from '../db/types';

export interface BlockTemplate {
  name: string;
  minutes: number;
  hint?: string;
}

export interface SessionTemplate {
  id: string;
  name: string;
  blocks: BlockTemplate[];
}

// Built-in session shapes from the brief. Editable templates come in Slice 2.
const FIDDLE: SessionTemplate[] = [
  {
    id: 'quick30',
    name: 'Quick 30',
    blocks: [
      { name: 'Warm-up', minutes: 5, hint: 'Long bows and scales with a drone' },
      { name: 'Technique', minutes: 5, hint: "This week's focus" },
      { name: 'New tune', minutes: 10, hint: 'The tune you are learning' },
      { name: 'Review', minutes: 5, hint: 'Two or three tunes you know' },
      { name: 'Play-through', minutes: 5, hint: 'Play one straight through and record it' }
    ]
  },
  {
    id: 'long60',
    name: 'Long 60',
    blocks: [
      { name: 'Warm-up', minutes: 5, hint: 'Long bows and scales with a drone' },
      { name: 'Technique', minutes: 10, hint: "This week's focus" },
      { name: 'New tune', minutes: 15, hint: 'The tune you are learning' },
      { name: 'Review', minutes: 15, hint: 'Tunes you know, neglected ones first' },
      { name: 'Play-through', minutes: 10, hint: 'Play a set straight through and record it' },
      { name: 'Free play', minutes: 5, hint: 'Whatever you like' }
    ]
  }
];

const GUITAR: SessionTemplate[] = [
  {
    id: 'quick30',
    name: 'Quick 30',
    blocks: [
      { name: 'Warm-up', minutes: 5, hint: 'Finger stretches, open chords' },
      { name: 'Technique', minutes: 5, hint: 'Chord changes, picking or strumming patterns' },
      { name: 'New song', minutes: 10, hint: 'The song you are learning' },
      { name: 'Review', minutes: 5, hint: 'Two or three songs you know' },
      { name: 'Play-through', minutes: 5, hint: 'Play one straight through and record it' }
    ]
  },
  {
    id: 'long60',
    name: 'Long 60',
    blocks: [
      { name: 'Warm-up', minutes: 5, hint: 'Finger stretches, open chords' },
      { name: 'Technique', minutes: 10, hint: 'Chord changes, picking or strumming patterns' },
      { name: 'New song', minutes: 15, hint: 'The song you are learning' },
      { name: 'Review', minutes: 15, hint: 'Songs you know, neglected ones first' },
      { name: 'Play-through', minutes: 10, hint: 'Play a few straight through and record them' },
      { name: 'Free play', minutes: 5, hint: 'Whatever you like' }
    ]
  }
];

export function templatesFor(instrument: Instrument): SessionTemplate[] {
  return instrument === 'guitar' ? GUITAR : FIDDLE;
}

export const totalMinutes = (t: SessionTemplate) => t.blocks.reduce((s, b) => s + b.minutes, 0);
