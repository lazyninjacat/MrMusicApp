// Bulk import from a spreadsheet: a CSV file (File > Download > CSV in Google Sheets)
// or cells copied straight from a sheet and pasted (tab separated).
import type { Piece } from '../db/types';
import type { newPiece } from '../db/repo';
import { detectFormat } from '../music/detect';
import { chordsOverWordsToChordPro, chordProMeta } from '../music/chordpro';
import { parseAbcMeta } from '../music/abc';

/** RFC 4180-ish parser: quoted fields, "" escapes, newlines inside quotes, CRLF. */
export function parseDelimited(text: string, delimiter?: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const delim = delimiter ?? guessDelimiter(src);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === '') {
      quoted = true;
    } else if (c === delim) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

function guessDelimiter(src: string): string {
  // Look at the header line only (outside quotes it's always a single line).
  const first = src.split(/\r?\n/)[0] ?? '';
  const counts = { '\t': 0, ',': 0, ';': 0 } as Record<string, number>;
  for (const ch of first) if (ch in counts) counts[ch]++;
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][1] > 0
    ? Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0]
    : ',';
}

const COLUMN_ALIASES: Record<string, string[]> = {
  title: ['title', 'song', 'name', 'tune', 'song title'],
  artist: ['artist', 'band', 'by', 'performer', 'composer'],
  key: ['key'],
  capo: ['capo'],
  bpm: ['bpm', 'tempo'],
  body: ['chart', 'chords', 'lyrics', 'body', 'content', 'text', 'abc', 'chordpro', 'tab', 'notation'],
  tuneType: ['type', 'tune type', 'rhythm', 'style'],
  instruments: ['instrument', 'instruments'],
  kind: ['kind'],
  tags: ['tags', 'tag', 'labels'],
  notes: ['notes', 'note', 'comments'],
  url: ['url', 'link', 'source']
};

export type ColumnMap = Partial<Record<keyof typeof COLUMN_ALIASES, number>>;

export function mapColumns(header: string[]): ColumnMap {
  const map: ColumnMap = {};
  header.forEach((h, i) => {
    const name = h.trim().toLowerCase();
    for (const [field, aliases] of Object.entries(COLUMN_ALIASES)) {
      if (aliases.includes(name) && map[field as keyof ColumnMap] === undefined) map[field as keyof ColumnMap] = i;
    }
  });
  return map;
}

export interface CsvCandidate {
  row: number;
  piece: ReturnType<typeof newPiece>;
  /** What the chart column contained before conversion. */
  sourceFormat: ReturnType<typeof detectFormat>;
  duplicateOf?: string;
  error?: string;
}

const normTitle = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();

const split = (s: string | undefined) => (s ?? '').split(/[,;]/).map((x) => x.trim()).filter(Boolean);

/** Turn spreadsheet rows (first row = headers) into pieces ready to add. */
export function rowsToCandidates(
  rows: string[][],
  existing: Pick<Piece, 'id' | 'title' | 'deletedAt'>[],
  defaultInstrument = 'guitar'
): { candidates: CsvCandidate[]; columns: ColumnMap; problem?: string } {
  if (rows.length < 2) return { candidates: [], columns: {}, problem: 'Need a header row and at least one song.' };
  const columns = mapColumns(rows[0]);
  if (columns.title === undefined && columns.body === undefined) {
    return {
      candidates: [],
      columns,
      problem: 'Could not find a "title" or "chart" column. Name the header cells e.g. Title, Artist, Key, Chart.'
    };
  }
  const known = new Map(existing.filter((p) => !p.deletedAt).map((p) => [normTitle(p.title), p.id]));
  const seenInFile = new Set<string>();
  const cell = (r: string[], f: keyof ColumnMap) => (columns[f] !== undefined ? (r[columns[f]!] ?? '').trim() : '');

  const candidates = rows.slice(1).map((r, i): CsvCandidate => {
    const rawBody = (columns.body !== undefined ? r[columns.body] ?? '' : '').replace(/\r\n/g, '\n').trim();
    let title = cell(r, 'title');
    const artist = cell(r, 'artist');
    const sourceFormat = detectFormat(rawBody);
    let body = rawBody;
    let format: Piece['format'] = 'none';
    let kind: Piece['kind'] = (cell(r, 'kind').toLowerCase() as Piece['kind']) || 'song';
    let key = cell(r, 'key') || undefined;
    let bpm = Number(cell(r, 'bpm')) || undefined;
    let tuneType = cell(r, 'tuneType').toLowerCase() || undefined;

    try {
      if (sourceFormat === 'abc') {
        const m = parseAbcMeta(body);
        format = 'abc';
        kind = 'tune';
        title ||= m.title ?? '';
        key ||= m.key;
        bpm ||= m.bpm;
        tuneType ||= m.rhythm;
      } else if (sourceFormat === 'chords-over-words' || sourceFormat === 'plain') {
        // Plain lyrics are valid ChordPro too (just no chords yet).
        body = sourceFormat === 'plain' ? body : chordsOverWordsToChordPro(body);
        format = 'chordpro';
      } else if (sourceFormat === 'chordpro') {
        format = 'chordpro';
        const m = chordProMeta(body);
        title ||= m.title ?? '';
        key ||= m.key;
        bpm ||= m.bpm;
      }
    } catch (e) {
      return {
        row: i + 2,
        sourceFormat,
        piece: {} as CsvCandidate['piece'],
        error: `Row ${i + 2}: couldn't read the chart (${(e as Error).message}).`
      };
    }

    // A spreadsheet "Capo" means the chart's chords are shapes played with that capo
    // (the Ultimate Guitar convention), so it's recorded in the chart itself.
    let capo = Number(cell(r, 'capo')) || 0;
    if (format === 'chordpro') {
      // Put the spreadsheet's details into the chart so it is self-describing.
      const header: string[] = [];
      if (title && !/\{(title|t):/i.test(body)) header.push(`{title: ${title}}`);
      if (artist && !/\{artist:/i.test(body)) header.push(`{artist: ${artist}}`);
      if (key && !/\{key:/i.test(body)) header.push(`{key: ${key}}`);
      if (capo && !/\{capo:/i.test(body)) header.push(`{capo: ${capo}}`);
      if (header.length) body = header.join('\n') + '\n' + body;
      if (!capo) capo = chordProMeta(body).capo ?? 0;
    }

    title ||= 'Untitled song';
    const nt = normTitle(title);
    const duplicateOf = known.get(nt) ?? (seenInFile.has(nt) ? 'earlier row' : undefined);
    seenInFile.add(nt);
    const instruments = split(cell(r, 'instruments')).map((x) => x.toLowerCase());
    const url = cell(r, 'url');

    return {
      row: i + 2,
      sourceFormat,
      duplicateOf,
      piece: {
        title,
        aliases: [],
        instruments: instruments.length ? instruments : [kind === 'tune' ? 'fiddle' : defaultInstrument],
        kind,
        tuneType,
        key,
        bpm,
        format,
        body,
        notes: cell(r, 'notes'),
        tags: split(cell(r, 'tags')),
        source: url ? { kind: /thesession\.org/.test(url) ? 'thesession' : 'other', url } : { kind: 'pasted' },
        practice: { readiness: 0 },
        display: { transpose: 0, capo, scrollSpeed: 1, scrollMode: 'smooth' }
      }
    };
  });
  return { candidates, columns };
}
