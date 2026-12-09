<script lang="ts">
  import type { LayoutProps } from './$types'
  import { resolve } from '$app/paths'
  import { page } from '$app/state'
  import { useI18n } from '#lib/i18n/context.ts'

  const { children, data }: LayoutProps = $props()
  const { t } = useI18n()

  // Two halves once there are spaces: my own space, which every traveller has, and the site's, which is mine alone.
  // With spaces off it's the one admin it always was, the outbox among my own tabs
  const twoParts = $derived(data.site.travellers)

  const mySpace = $derived([
    { path: '/admin', label: 'admin.overview', shown: true },
    { path: '/admin/trips', label: 'admin.trips.title', shown: true },
    { path: '/admin/someday', label: 'admin.someday.title', shown: true },
    { path: '/admin/homes', label: 'admin.homes.title', shown: true },
    { path: '/admin/guests', label: 'admin.guests.title', shown: true },
    { path: '/admin/invites', label: 'admin.invites.title', shown: true },
    { path: '/admin/requests', label: 'admin.requests.title', shown: true },
    { path: '/admin/site/outbox', label: 'admin.notifications.title', shown: data.site.outbox && !twoParts },
    { path: '/admin/keys', label: 'admin.keys.title', shown: true },
    { path: '/admin/space', label: 'admin.space.title', shown: data.settings },
  ] as const)

  const theSite = [
    { path: '/admin/site', label: 'admin.site.overview', shown: true },
    { path: '/admin/site/travellers', label: 'admin.travellers.title', shown: true },
    { path: '/admin/site/outbox', label: 'admin.notifications.title', shown: true },
    { path: '/admin/site/settings', label: 'admin.site.settings.title', shown: true },
  ] as const

  const sections = $derived(data.part === 'site'
    ? theSite
    : mySpace)

  // An overview is only current on itself. Every other tab is current on its own pages too
  const current = (path: string) => {
    const here = page.route.id === path || (path !== '/admin' && path !== '/admin/site' && page.route.id?.startsWith(`${path}/`))
    return here
      ? 'page' as const
      : undefined
  }

  const count = (path: string) => path === '/admin/requests'
    ? data.pendingRequests
    : path === '/admin/someday'
      ? data.pendingSuggestions
      : path === '/admin/site/travellers'
        ? data.pendingSpaces
        : 0

  let strip = $state<HTMLElement>()

  // Where the strip has had to scroll, the tab for the page I'm on comes into view with it
  $effect(() => {
    void page.route.id
    strip?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' })
  })
</script>

<!-- Index tabs on every admin page: down the left edge where there's room, along the top where there isn't. Over
     them, once there are spaces, the two drawers they come out of -->
<div class="office">
  {#if data.desk}
    <div class="rail" class:site={data.part === 'site'}>
      {#if twoParts}
        <nav class="parts" aria-label={t('admin.parts')}>
          <a href={resolve('/admin')} aria-current={data.part === 'space'
            ? 'true'
            : undefined}>{t('admin.mySpace')}</a>
          <a href={resolve('/admin/site')} aria-current={data.part === 'site'
            ? 'true'
            : undefined}>
            {t('admin.site.title')}
            {#if data.part === 'space' && data.pendingSpaces}
              <span class="count">{data.pendingSpaces}</span>
            {/if}
          </a>
        </nav>
      {/if}
      <nav class="tabs" aria-label={twoParts
        ? t(data.part === 'site'
            ? 'admin.site.title'
            : 'admin.mySpace')
        : t('admin.title')} bind:this={strip}>
        {#each sections.filter(section => section.shown) as { path, label } (path)}
          {@const waiting = count(path)}
          <a href={resolve(path)} aria-current={current(path)}>
            {t(label)}
            {#if waiting}
              <span class="count">{waiting}</span>
            {/if}
          </a>
        {/each}
      </nav>
    </div>
  {/if}

  <div class="desk">
    {@render children()}
  </div>
</div>

<style lang="scss">
  // One row, always. A second row of tabs has nothing to stand on, so on a narrow screen the strip scrolls sideways
  .tabs {
    display: flex;
    gap: 0.15rem;
    padding: 1rem 1.25rem 0;
    overflow-x: auto;
    border-bottom: 1.5px dashed var(--line);
    font-family: var(--font-type);
    font-size: 0.85rem;
    scrollbar-width: none;

    &::-webkit-scrollbar {
      display: none;
    }

    a {
      display: inline-flex;
      flex: none;
      gap: 0.4rem;
      align-items: center;
      // The strip clips what hangs below it, so the tab stops at the line and covers it with its own paper edge
      padding: 0.35rem 0.6rem 0.3rem;
      white-space: nowrap;
      border: 1.5px solid transparent;
      border-bottom: 0;
      border-radius: 5px 5px 0 0;
      color: var(--ink-soft);
      text-decoration: none;

      &:hover {
        color: var(--stamp);
      }
    }

    // The tab in front, in the lighter paper
    [aria-current='page'] {
      border-color: var(--line);
      background: var(--paper-light);
      color: var(--ink);
    }
  }

  // The two drawers: my space and the site. Kraft labels like the pigeonholes wear, the open one in clean paper
  .parts {
    display: flex;
    gap: 0.5rem;
    max-width: 26rem;
    padding: 1rem 1.25rem 0;
    font-family: var(--font-type);
    font-size: 0.78rem;
    letter-spacing: 0.1em;
    text-transform: uppercase;

    a {
      display: inline-flex;
      flex: 1 1 0;
      gap: 0.4rem;
      align-items: center;
      justify-content: center;
      min-width: 0;
      padding: 0.45rem 0.6rem 0.35rem;
      border: 1.5px dashed var(--line);
      border-radius: var(--radius);
      background-color: var(--paper-light);
      background-image: linear-gradient(color-mix(in srgb, var(--paper-light) 70%, transparent), color-mix(in srgb, var(--paper-light) 70%, transparent)), var(--grain-kraft);
      background-size: auto, 512px;
      background-blend-mode: normal, var(--grain-blend);
      color: var(--sepia);
      text-align: center;
      text-decoration: none;

      &:hover {
        color: var(--stamp);
      }
    }

    [aria-current='true'] {
      border-style: solid;
      border-color: var(--ink);
      background-image: none;
      color: var(--ink);
    }
  }

  // The site's drawer is struck in the stamp's red, so there's no mistaking which half I'm working in
  .rail.site .parts [aria-current='true'] {
    border-color: var(--stamp);
    color: var(--stamp);
  }

  @media (min-width: 60rem) {
    .office {
      display: grid;
      grid-template-columns: 13.5rem minmax(0, 1fr);
      align-items: start;
    }

    // The strip stood on its end, under the drawers. It stays put under the header while the page beside it scrolls
    .rail {
      position: sticky;
      top: var(--header-height, 3.8rem);
      display: flex;
      flex-direction: column;
      height: calc(100dvh - var(--header-height, 3.8rem));
      overflow: hidden auto;
      border-right: 1.5px dashed var(--line);
    }

    .parts {
      flex-wrap: wrap;
      padding: 1.5rem 1rem 0 1.25rem;
      font-size: 0.72rem;
    }

    .tabs {
      flex-direction: column;
      padding: 1.5rem 0 1.5rem 1.25rem;
      overflow: visible;
      border-bottom: 0;
      font-size: 0.9rem;

      a {
        padding: 0.45rem 0.75rem;
        border: 1.5px solid transparent;
        border-right: 0;
        border-radius: 5px 0 0 5px;
      }

      [aria-current='page'] {
        border-color: var(--line);
      }
    }

    // Nothing to centre a page on with the tabs beside it, so it starts where they end
    .desk :global(.page) {
      max-width: 46rem;
      margin: 0;
      padding: 1.25rem 2.5rem 3rem;
    }

    .desk :global(.page.wide) {
      max-width: 78rem;
    }
  }

  // Two things to do on one page get a column each: what's there, and the form that adds to it
  @media (min-width: 84rem) {
    .desk :global(.page.split) {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0 3.5rem;
      align-items: start;
      max-width: 88rem;
    }

    .desk :global(.page.split > :not(section)) {
      grid-column: 1 / -1;
    }
  }

  .count {
    display: inline-grid;
    place-items: center;
    min-width: 1.25rem;
    height: 1.25rem;
    padding: 0 0.3rem;
    border-radius: 0.65rem;
    background: var(--stamp);
    color: var(--paper-light);
    font-size: 0.75rem;
    letter-spacing: 0;
    line-height: 1;
  }
</style>
