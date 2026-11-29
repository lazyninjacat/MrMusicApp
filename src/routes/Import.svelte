<script lang="ts">
  import { db } from '../lib/db/schema';
  import { addPiece, updatePiece } from '../lib/db/repo';
  import { readBackupFile, planImport, applyImport, type ImportPlan, type ImportOutcome } from '../lib/backup/import';
  import { parseDelimited, rowsToCandidates, type CsvCandidate } from '../lib/backup/csv';
  import { deliverFile } from '../lib/backup/export';
  import { INSTRUMENTS } from '../lib/db/types';

  type Stage =
    | { kind: 'pick' }
    | { kind: 'backup'; plan: ImportPlan; fileName: string }
    | { kind: 'csv'; candidates: CsvCandidate[]; problem?: string }
    | { kind: 'done'; message: string };

  // $state.raw: the stage holds whole backups; deep proxies are unnecessary (it's only
  // ever replaced, never mutated) and IndexedDB can't store proxied records.
  let stage = $state.raw<Stage>({ kind: 'pick' });
  let error = $state('');
  let busy = $state(false);
  let pasted = $state('');
  let mode = $state<'merge' | 'replace'>('merge');
  let csvInstrument = $state('guitar');
  let chosen = $state<Record<number, boolean>>({});
  let lastRows: string[][] = [];

  async function onFile(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    error = '';
    busy = true;
    try {
      if (/\.(csv|tsv|txt)$/i.test(file.name)) {
        await previewCsv(await file.text());
      } else {
        const backup = await readBackupFile(file);
        stage = { kind: 'backup', plan: await planImport(backup), fileName: file.name };
      }
    } catch (err) {
      error = (err as Error).message;
    } finally {
      busy = false;
    }
  }

  async function previewCsv(text: string) {
    lastRows = parseDelimited(text);
    await rebuildCsv();
  }

  async function rebuildCsv() {
    const existing = await db.pieces.toArray();
    const { candidates, problem } = rowsToCandidates(lastRows, existing, csvInstrument);
    // Duplicates start unticked so nothing in the library is overwritten by accident.
    chosen = Object.fromEntries(candidates.map((c) => [c.row, !c.duplicateOf && !c.error]));
    stage = { kind: 'csv', candidates, problem };
  }

  async function importBackup() {
    if (stage.kind !== 'backup') return;
    if (mode === 'replace' && !confirm('Replace your data with the contents of this file? Anything not in the file will be removed.')) return;
    busy = true;
    try {
      const r: ImportOutcome = await applyImport(stage.plan, mode);
      stage = {
        kind: 'done',
        message: `Imported. Your library has ${(await db.pieces.filter((p) => !p.deletedAt).count())} pieces${
          r.mediaWritten ? `, and ${r.mediaWritten} recording(s) were restored` : ''
        }.`
      };
    } catch (err) {
      error = (err as Error).message;
    } finally {
      busy = false;
    }
  }

  async function importCsv() {
    if (stage.kind !== 'csv') return;
    busy = true;
    let added = 0;
    let updated = 0;
    try {
      for (const c of stage.candidates) {
        if (!chosen[c.row] || c.error) continue;
        if (c.duplicateOf && c.duplicateOf !== 'earlier row') {
          // Overwrite the chart and details, keep practice history and display settings.
          const { practice: _p, display: _d, ...rest } = c.piece;
          await updatePiece(c.duplicateOf, rest);
          updated++;
        } else {
          await addPiece(c.piece);
          added++;
        }
      }
      stage = { kind: 'done', message: `Added ${added} song(s)${updated ? `, updated ${updated}` : ''}.` };
    } catch (err) {
      error = (err as Error).message;
    } finally {
      busy = false;
    }
  }

  function downloadTemplate() {
    const csv =
      'Title,Artist,Key,Capo,Tempo,Type,Tags,Notes,Chart\r\n' +
      '"Example Song","Some Artist",G,2,96,,"singalong","Learned from the songbook","G         C        G\nWords of the first line here\n      Em      C       D\nWords of the second line"\r\n';
    void deliverFile(new Blob([csv], { type: 'text/csv' }), 'practice-songs-template.csv');
  }

  const STATUS: Record<string, string> = {
    'chords-over-words': 'chords converted',
    chordpro: 'ChordPro',
    abc: 'ABC tune',
    plain: 'lyrics only',
    empty: 'no chart'
  };

  let selectedCount = $derived(Object.values(chosen).filter(Boolean).length);
</script>

<div class="page stack">
  <div class="row">
    <a class="btn ghost icon" href="#/settings" aria-label="Back">←</a>
    <h1 class="grow">Import</h1>
  </div>

  {#if error}<p class="banner warn">{error}</p>{/if}

  {#if stage.kind === 'pick'}
    <section class="card stack">
      <h2>From a file</h2>
      <p class="muted small">
        A Practice backup or library file (.zip or .json), or a spreadsheet saved as CSV.
      </p>
      <label class="btn primary file">
        {busy ? 'Reading…' : 'Choose file'}
        <input type="file" accept=".zip,.json,.csv,.tsv,.txt,application/zip,application/json,text/csv" onchange={onFile} disabled={busy} />
      </label>
    </section>

    <section class="card stack">
      <h2>Paste from a spreadsheet</h2>
      <p class="muted small">
        Select the cells in Google Sheets or Excel, header row included, copy, and paste here. Recognised column names:
        Title, Artist, Key, Capo, Tempo, Type, Instrument, Tags, Notes, Chart (or Chords / Lyrics).
      </p>
      <textarea bind:value={pasted} placeholder={'Title\tArtist\tKey\tChart\n…'}></textarea>
      <div class="row">
        <button class="primary" disabled={!pasted.trim()} onclick={() => previewCsv(pasted)}>Preview</button>
        <button class="ghost" onclick={downloadTemplate}>Download a CSV template</button>
      </div>
    </section>
  {:else if stage.kind === 'backup'}
    {@const d = stage.plan.backup.data}
    {@const m = stage.plan.merges}
    <section class="card stack">
      <h2>{d.scope === 'full' ? 'Full backup' : 'Library'}: {stage.fileName}</h2>
      <p class="muted small">Made {new Date(d.exportedAt).toLocaleString()} · app {d.app}</p>
      <table>
        <thead><tr><th></th><th>New</th><th>Newer</th><th>Deleted</th><th>Same / older</th></tr></thead>
        <tbody>
          {#each Object.entries(m) as [name, r] (name)}
            <tr><td class="cap">{name}</td><td>{r.added}</td><td>{r.updated}</td><td>{r.deletions}</td><td>{r.unchanged}</td></tr>
          {/each}
        </tbody>
      </table>
      {#if stage.plan.backup.media.size}
        <p class="small">Includes {stage.plan.backup.media.size} recording file(s).</p>
      {/if}
      <fieldset class="stack">
        <label class="opt"><input type="radio" bind:group={mode} value="merge" />
          <span><strong>Merge</strong> (recommended): add new items and keep whichever copy of each piece was edited most recently.</span></label>
        <label class="opt"><input type="radio" bind:group={mode} value="replace" />
          <span><strong>Replace</strong>: make this device match the file exactly ({d.scope === 'library' ? 'library only; sessions and recordings are untouched' : 'everything'}).</span></label>
      </fieldset>
      <div class="row">
        <button class="ghost" onclick={() => (stage = { kind: 'pick' })}>Cancel</button>
        <button class="primary" disabled={busy} onclick={importBackup}>{busy ? 'Importing…' : 'Import'}</button>
      </div>
    </section>
  {:else if stage.kind === 'csv'}
    <section class="card stack">
      {#if stage.problem}
        <p class="banner warn">{stage.problem}</p>
        <button class="ghost" onclick={() => (stage = { kind: 'pick' })}>Back</button>
      {:else}
        <div class="row">
          <h2 class="grow">{stage.candidates.length} row(s)</h2>
          <label class="inline" for="csv-inst">Instrument if not given</label>
          <select id="csv-inst" class="narrow" bind:value={csvInstrument} onchange={rebuildCsv}>
            {#each INSTRUMENTS as i (i)}<option value={i}>{i}</option>{/each}
          </select>
        </div>
        <ul class="cands">
          {#each stage.candidates as c (c.row)}
            <li class:dim={!chosen[c.row]}>
              <label class="opt">
                <input type="checkbox" bind:checked={chosen[c.row]} disabled={!!c.error} />
                <span class="grow">
                  {#if c.error}
                    <span class="err">{c.error}</span>
                  {:else}
                    <strong>{c.piece.title}</strong>
                    <span class="muted small">
                      {[c.piece.key, STATUS[c.sourceFormat]].filter(Boolean).join(' · ')}
                    </span>
                    {#if c.duplicateOf === 'earlier row'}
                      <span class="chip">same title as an earlier row</span>
                    {:else if c.duplicateOf}
                      <span class="chip warnchip">already in library: tick to overwrite its chart</span>
                    {/if}
                  {/if}
                </span>
              </label>
            </li>
          {/each}
        </ul>
        <div class="row">
          <button class="ghost" onclick={() => (stage = { kind: 'pick' })}>Cancel</button>
          <button class="primary" disabled={busy || !selectedCount} onclick={importCsv}>
            {busy ? 'Importing…' : `Import ${selectedCount}`}
          </button>
        </div>
      {/if}
    </section>
  {:else}
    <section class="card stack">
      <p><strong>{stage.message}</strong></p>
      <div class="row">
        <a class="btn primary" href="#/">Go to library</a>
        <button class="ghost" onclick={() => { pasted = ''; stage = { kind: 'pick' }; }}>Import more</button>
      </div>
    </section>
  {/if}
</div>

<style>
  .small { font-size: 0.85rem; }
  .file { position: relative; overflow: hidden; align-self: flex-start; }
  .file input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
  table { border-collapse: collapse; width: 100%; font-size: 0.9rem; }
  th, td { text-align: right; padding: 0.3rem 0.5rem; border-bottom: 1px solid var(--border); }
  th:first-child, td:first-child { text-align: left; }
  .cap { text-transform: capitalize; }
  fieldset { border: none; padding: 0; margin: 0; }
  .opt { display: flex; gap: 0.6rem; align-items: flex-start; color: var(--text); font-size: 0.95rem; margin: 0; }
  .opt input { width: auto; min-height: 0; margin-top: 0.3rem; }
  .cands { list-style: none; margin: 0; padding: 0; max-height: 55vh; overflow: auto; border: 1px solid var(--border); border-radius: 10px; }
  .cands li { padding: 0.5rem 0.75rem; border-bottom: 1px solid var(--border); }
  .cands li.dim { opacity: 0.6; }
  .cands .grow { display: flex; flex-wrap: wrap; gap: 0.4rem; align-items: center; }
  .warnchip { color: var(--gold); }
  .err { color: var(--danger); }
  .inline { margin: 0; }
  .narrow { width: auto; text-transform: capitalize; }
</style>
