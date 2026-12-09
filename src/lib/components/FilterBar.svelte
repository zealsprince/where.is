<script lang="ts">
  import type { Attachment } from 'svelte/attachments'
  import type { Filterable, TripFilter } from '#lib/filters.ts'
  import { resolve } from '$app/paths'
  import { page } from '$app/state'
  import Flag from '#lib/components/Flag.svelte'
  import ModeGlyph from '#lib/components/postal/ModeGlyph.svelte'
  import { filtering, filterOptions, withFilter, withoutFilters } from '#lib/filters.ts'
  import { useI18n } from '#lib/i18n/context.ts'

  interface Props {
    trips: readonly Filterable[]
    filter: TripFilter
    /** What the mode filter is called, in the words of whose trips these are */
    modeLabel?: string
  }

  const { t } = useI18n()
  const { trips, filter, modeLabel = t('home.filters.mode') }: Props = $props()

  const options = $derived(filterOptions(trips))

  // The page has the same one. The resolve lint only follows a resolve() made in the file that links. Filters stay in
  // the space they were picked in
  const href = (params: { toString: () => string }) => {
    const query = params.toString()
    return query
      ? resolve(`${page.params.space ?? ''}?${query}`)
      : resolve('/[[space=space]]', { space: page.params.space })
  }

  // The filter dropdowns close on a pick, a click anywhere else or Escape, and opening one closes the others
  const dropdowns: Attachment<HTMLElement> = (node) => {
    const close = (except?: Element) => {
      for (const open of node.querySelectorAll('details[open]')) {
        if (open !== except)
          open.removeAttribute('open')
      }
    }
    const outside = (event: PointerEvent) => {
      if (!node.contains(event.target as Node))
        close()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape')
        close()
    }
    const toggled = (event: Event) => {
      const details = event.target as HTMLDetailsElement
      if (details.open)
        close(details)
    }
    const picked = (event: MouseEvent) => {
      if ((event.target as Element).closest('.menu a'))
        close()
    }

    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    node.addEventListener('toggle', toggled, true)
    node.addEventListener('click', picked)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
      node.removeEventListener('toggle', toggled, true)
      node.removeEventListener('click', picked)
    }
  }
</script>

{#if trips.length > 1}
<nav class="filters" aria-label={t('home.filters.label')} {@attach dropdowns}>
  {#if options.modes.length > 1}
    <details class="filter" class:on={filter.mode}>
      <summary title={modeLabel}>
        {#if filter.mode}
          <ModeGlyph mode={filter.mode} label={t(`look.modes.${filter.mode}`)} />
        {:else}
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label={modeLabel}>
            <rect x="4" y="7" width="16" height="12" rx="2" /><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M9 11v4M15 11v4" />
          </svg>
        {/if}
      </summary>
      <ul class="menu plain-list">
        <li><a href={href(withFilter(page.url.searchParams, 'mode', null))} aria-current={filter.mode ? undefined : 'true'} data-sveltekit-replacestate data-sveltekit-reset="false">{t('home.filters.anyMode')}</a></li>
        {#each options.modes as mode (mode)}
          <li><a href={href(withFilter(page.url.searchParams, 'mode', mode))} aria-current={filter.mode === mode
            ? 'true'
            : undefined} data-sveltekit-replacestate data-sveltekit-reset="false"><ModeGlyph {mode} />{t(`look.modes.${mode}`)}</a></li>
        {/each}
      </ul>
    </details>
  {/if}
  <details class="filter" class:on={filter.country}>
    <summary title={t('home.filters.country')}>
      {#if filter.country}
        <Flag country={filter.country} />
        <span class="visually-hidden">{filter.country}</span>
      {:else}
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label={t('home.filters.country')}>
          <circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3Z" />
        </svg>
      {/if}
    </summary>
    <ul class="menu plain-list">
      <li><a href={href(withFilter(page.url.searchParams, 'country', null))} aria-current={filter.country ? undefined : 'true'} data-sveltekit-replacestate data-sveltekit-reset="false">{t('home.filters.anyCountry')}</a></li>
      {#each options.countries as country (country)}
        <li><a href={href(withFilter(page.url.searchParams, 'country', country))} aria-current={filter.country === country
          ? 'true'
          : undefined} data-sveltekit-replacestate data-sveltekit-reset="false"><Flag {country} />{country}</a></li>
      {/each}
    </ul>
  </details>
  <details class="filter" class:on={filter.year}>
    <summary title={t('home.filters.year')}>
      {#if filter.year}
        <span class="year">{filter.year}</span>
      {:else}
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label={t('home.filters.year')}>
          <rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" />
        </svg>
      {/if}
    </summary>
    <ul class="menu plain-list">
      <li><a href={href(withFilter(page.url.searchParams, 'year', null))} aria-current={filter.year ? undefined : 'true'} data-sveltekit-replacestate data-sveltekit-reset="false">{t('home.filters.anyYear')}</a></li>
      {#each options.years as year (year)}
        <li><a href={href(withFilter(page.url.searchParams, 'year', year))} aria-current={filter.year === year
          ? 'true'
          : undefined} data-sveltekit-replacestate data-sveltekit-reset="false">{year}</a></li>
      {/each}
    </ul>
  </details>
  {#if filtering(filter)}
    <a class="clear" href={href(withoutFilters(page.url.searchParams))} title={t('home.filters.clear')} data-sveltekit-replacestate data-sveltekit-reset="false">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" role="img" aria-label={t('home.filters.clear')}><path d="M6 6l12 12M18 6L6 18" /></svg>
    </a>
  {/if}
</nav>
{/if}

<style lang="scss">
  .filters {
    display: flex;
    flex: none;
    gap: 0.3rem;
    align-items: center;
    font-family: var(--font-type);
    font-size: 0.8rem;
  }

  // A flag carries a gap on its left for when it follows a country's name. Here it stands first, or alone in the chip
  .filters :global(.flag) {
    margin-left: 0;
  }

  .filter {
    position: relative;

    summary {
      display: grid;
      place-items: center;
      min-width: 1.9rem;
      height: 1.9rem;
      padding: 0 0.3rem;
      border: 1px dashed var(--line);
      border-radius: 4px;
      color: var(--ink-soft);
      font-size: 1.05rem;
      list-style: none;
      cursor: pointer;

      &::-webkit-details-marker {
        display: none;
      }

      svg {
        width: 1.05rem;
        height: 1.05rem;
      }
    }

    &.on summary {
      border: 1.5px solid var(--stamp);
      color: var(--stamp);
    }

    &[open] summary {
      background: var(--paper-light);
    }
  }

  .year {
    font-size: 0.75rem;
  }

  // Hangs from the icon's right edge, so it opens into the sidebar and not over the map
  .menu {
    position: absolute;
    top: calc(100% + 0.3rem);
    right: 0;
    z-index: 5;
    min-width: 11rem;
    max-height: 18rem;
    margin: 0;
    padding: 0.3rem;
    overflow-y: auto;
    border: 1px solid var(--line);
    border-radius: 4px;
    background: var(--paper-light);
    box-shadow: var(--shadow);

    a {
      display: flex;
      gap: 0.5rem;
      align-items: center;
      padding: 0.35rem 0.5rem;
      border-radius: 3px;
      color: inherit;
      text-decoration: none;

      &:hover,
      &:focus-visible {
        background: var(--paper-deep);
      }

      &[aria-current] {
        color: var(--stamp);
      }
    }
  }

  .clear {
    display: grid;
    place-items: center;
    width: 1.6rem;
    height: 1.6rem;
    color: var(--stamp);

    svg {
      width: 0.95rem;
      height: 0.95rem;
    }
  }
</style>
