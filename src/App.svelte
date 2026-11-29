<script lang="ts">
  import Router, { router } from 'svelte-spa-router';
  import Library from './routes/Library.svelte';
  import Session from './routes/Session.svelte';
  import Takes from './routes/Takes.svelte';
  import Settings from './routes/Settings.svelte';
  import NotFound from './routes/NotFound.svelte';
  import { wrap } from 'svelte-spa-router/wrap';

  // Piece screens pull in the notation libraries (abcjs, ChordSheetJS), so they load on demand.
  const PieceView = wrap({ asyncComponent: () => import('./routes/PieceView.svelte') });
  const PieceEdit = wrap({ asyncComponent: () => import('./routes/PieceEdit.svelte') });
  const Import = wrap({ asyncComponent: () => import('./routes/Import.svelte') });
  import UpdatePrompt from './components/UpdatePrompt.svelte';
  import SessionWatcher from './components/SessionWatcher.svelte';
  import Recorder from './components/Recorder.svelte';
  import { activeSession, clock } from './lib/practice/active.svelte';
  import { activeMs, formatClock } from './lib/practice/session';

  const routes = {
    '/': Library,
    '/add': PieceEdit,
    '/piece/:id': PieceView,
    '/piece/:id/edit': PieceEdit,
    '/session': Session,
    '/takes': Takes,
    '/settings': Settings,
    '/import': Import,
    '*': NotFound
  };

  const tabs = [
    { href: '/', label: 'Library', icon: 'M4 5h16M4 12h16M4 19h10' },
    { href: '/session', label: 'Practise', icon: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z' },
    { href: '/takes', label: 'Takes', icon: 'M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zM6 11a6 6 0 0 0 12 0M12 17v4' },
    { href: '/settings', label: 'Settings', icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 12h2M18 12h2M12 4v2M12 18v2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M6.3 17.7l1.4-1.4M16.3 7.7l1.4-1.4' }
  ];

  const isActive = (href: string, loc: string) =>
    href === '/' ? loc === '/' || loc.startsWith('/piece') || loc.startsWith('/add') : loc.startsWith(href);

  // Hide the nav on the full-screen chart view so the music gets the whole screen.
  let hideNav = $derived(/^\/piece\/[^/]+$/.test(router.location));
</script>

<main>
  <Router {routes} restoreScrollState />
</main>

{#if !hideNav}
  <nav aria-label="Main">
    {#each tabs as t (t.href)}
      <a href={'#' + t.href} class:active={isActive(t.href, router.location)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={t.icon} /></svg>
        {#if t.href === '/session' && $activeSession}
          <!-- A session is running: show its time so it's never forgotten in the background. -->
          <span class="running" class:paused={!!$activeSession.pausedAt}>{formatClock(activeMs($activeSession, clock.now))}</span>
        {:else}
          <span>{t.label}</span>
        {/if}
      </a>
    {/each}
  </nav>
{/if}

<UpdatePrompt />
<SessionWatcher />
<Recorder />

<style>
  nav {
    position: fixed;
    inset: auto 0 0 0;
    height: calc(var(--nav-h) + env(safe-area-inset-bottom));
    padding-bottom: env(safe-area-inset-bottom);
    display: flex;
    background: var(--surface);
    border-top: 1px solid var(--border);
    z-index: 20;
  }
  nav a {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    color: var(--muted);
    text-decoration: none;
    font-size: 0.75rem;
  }
  nav a.active { color: var(--accent); font-weight: 600; }
  .running { color: var(--accent); font-weight: 700; font-variant-numeric: tabular-nums; }
  .running.paused { color: var(--muted); }
  nav svg { width: 24px; height: 24px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
</style>
