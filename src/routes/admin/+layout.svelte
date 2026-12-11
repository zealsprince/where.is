<script lang="ts">
  import type { LayoutProps } from './$types'
  import { resolve } from '$app/paths'
  import { page } from '$app/state'
  import ToolGlyph from '#lib/components/ToolGlyph.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { adminTabs } from './tabs.ts'

  const { children, data }: LayoutProps = $props()
  const { t } = useI18n()

  // With spaces on these pages are two places, each with its own button in the header: Settings for my own space,
  // which every traveller has, and Admin for the site, which is mine alone. With spaces off it's all Admin
  const name = $derived(data.part === 'space' && data.user?.settings
    ? t('nav.settings')
    : t('admin.title'))
  const groups = $derived(adminTabs(data))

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

<!-- Index tabs on every admin page: down the left edge where there's room, along the top where there isn't -->
<div class="office">
  {#if data.desk}
    <div class="rail">
      <nav class="tabs" aria-label={name} bind:this={strip}>
        {#each groups as group, index (group[0].path)}
          {#if index}
            <span class="seam" aria-hidden="true"></span>
          {/if}
          {#each group as { path, label, icon } (path)}
            {@const waiting = count(path)}
            <a href={resolve(path)} aria-current={current(path)}>
              <ToolGlyph tool={icon} />
              {t(label)}
              {#if waiting}
                <span class="count">{waiting}</span>
              {/if}
            </a>
          {/each}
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

    // Between two groups of tabs, a short dashed rule
    .seam {
      flex: none;
      align-self: center;
      height: 1rem;
      margin: 0 0.3rem;
      border-left: 1.5px dashed var(--line);
    }
  }

  @media (min-width: 60rem) {
    .office {
      display: grid;
      grid-template-columns: 13.5rem minmax(0, 1fr);
      align-items: start;
    }

    // The strip stood on its end. It stays put under the header while the page beside it scrolls
    .rail {
      position: sticky;
      top: var(--header-height, 3.8rem);
      display: flex;
      flex-direction: column;
      height: calc(100dvh - var(--header-height, 3.8rem));
      overflow: hidden auto;
      border-right: 1.5px dashed var(--line);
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

      .seam {
        align-self: stretch;
        height: 0;
        margin: 0.45rem 1.25rem 0.45rem 0.75rem;
        border-top: 1.5px dashed var(--line);
        border-left: 0;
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
