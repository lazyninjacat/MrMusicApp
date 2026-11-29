# Practice

A personal, local-first music practice app (fiddle and guitar, piano later): tunes in ABC, songs in ChordPro, practice sessions, and practice recordings.

Installable PWA, built with Svelte 5, Vite, Dexie (IndexedDB) and OPFS. All data stays on the device; it works offline.

## Develop

```sh
npm install
npm run dev      # dev server
npm test         # unit tests
npm run check    # type-check
npm run build    # production build in dist/
```

Pushes to `main` deploy to GitHub Pages via `.github/workflows/deploy.yml`.
