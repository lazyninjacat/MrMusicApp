// Guess what a pasted body is, so one text box can take ABC, ChordPro, or plain
// "chords over lyrics" text (the Ultimate Guitar style), without asking the user.
export type DetectedFormat = 'abc' | 'chordpro' | 'chords-over-words' | 'plain' | 'empty';

const CHORD_RE =
  /^\(?[A-G](#|b)?(maj|min|m|dim|aug|sus|add|M)?\d{0,2}(sus\d|add\d|b\d|#\d|maj\d|M\d)*(\/[A-G](#|b)?)?\)?$/;

export function isChordToken(t: string): boolean {
  return CHORD_RE.test(t);
}

/** A line made (mostly) of chord names, e.g. "G     C    D7   G". */
export function isChordLine(line: string): boolean {
  const tokens = line.trim().split(/\s+/).filter((t) => t && !/^[|/\-x.:]+$/i.test(t));
  if (tokens.length === 0) return false;
  const chords = tokens.filter(isChordToken).length;
  return chords / tokens.length >= 0.75;
}

export function detectFormat(text: string): DetectedFormat {
  const body = text.trim();
  if (!body) return 'empty';
  const lines = body.split(/\r?\n/);

  // ABC: header fields like "X:1", "T:Title", "K:G". K: is required by the standard.
  const headerFields = lines.filter((l) => /^[A-Za-z]:/.test(l.trim()));
  const hasKey = lines.some((l) => /^K:/.test(l.trim()));
  if (hasKey && headerFields.length >= 2) return 'abc';

  // ChordPro: {directives} or inline [Chords].
  const directives = lines.filter((l) => /^\s*\{[a-z_]+(:.*)?\}\s*$/i.test(l)).length;
  const inlineChords = (body.match(/\[[A-G][^\]\s]{0,8}\]/g) ?? []).length;
  if (directives >= 1 || inlineChords >= 2) return 'chordpro';

  const nonEmpty = lines.filter((l) => l.trim());
  const chordLines = nonEmpty.filter(isChordLine).length;
  if (chordLines >= 1 && chordLines / nonEmpty.length >= 0.15) return 'chords-over-words';

  return 'plain';
}
