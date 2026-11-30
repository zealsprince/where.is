<script lang="ts">
  import type { LayoutProps } from './$types'
  import { invalidate } from '$app/navigation'
  import { asset, resolve } from '$app/paths'
  import favicon from '#lib/assets/favicon.svg?no-inline'
  import Mark from '#lib/components/postal/Mark.svelte'
  import { setI18n } from '#lib/i18n/context.ts'
  import { PAGE_COLORS, prefersDark } from '#lib/theme.ts'
  import '../app.scss'

  const { children, data }: LayoutProps = $props()

  const { t } = setI18n(() => data.locale)

  let headerHeight = $state(0)

  // The server writes data-theme into the page it sends. From then on the switch changes it without a reload
  $effect(() => {
    document.documentElement.dataset.theme = data.theme ?? ''
  })

  // Without scripts the form posts and the page comes back in the other theme. With them the page stays where it is,
  // map and all
  async function switchTheme(event: SubmitEvent) {
    event.preventDefault()

    // Picking what the system shows anyway hands the choice back to it, so the site follows it again from then on
    const choice = (event.submitter as HTMLButtonElement).value
    const body = new FormData()
    body.set('theme', (choice === 'dark') === prefersDark()
      ? 'auto'
      : choice)

    await fetch(resolve('/theme'), { method: 'POST', body, redirect: 'manual' })
    await invalidate('app:theme')
  }
</script>

<svelte:head>
  <link rel="icon" href={favicon} />
  <link rel="apple-touch-icon" href={asset('apple-touch-icon.png')} />
  {#if data.theme}
    <meta name="theme-color" content={PAGE_COLORS[data.theme]} />
  {:else}
    <meta name="theme-color" media="(prefers-color-scheme: light)" content={PAGE_COLORS.light} />
    <meta name="theme-color" media="(prefers-color-scheme: dark)" content={PAGE_COLORS.dark} />
  {/if}
</svelte:head>

<!-- Noise that pushes a sheet's outline around by a few pixels, so paper has the edge of something cut by hand.
     Two of them, so neighbouring sheets don't share a silhouette. Zero-sized and not hidden, because a filter
     inside a display: none svg stops working in some browsers -->
<svg class="filters" width="0" height="0" aria-hidden="true" focusable="false">
  <filter id="deckle" x="-10%" y="-10%" width="120%" height="120%">
    <feTurbulence type="fractalNoise" baseFrequency="0.03 0.045" numOctaves="2" seed="4" result="noise" />
    <feDisplacementMap in="SourceGraphic" in2="noise" scale="6" xChannelSelector="R" yChannelSelector="G" />
  </filter>
  <filter id="deckle-b" x="-10%" y="-10%" width="120%" height="120%">
    <feTurbulence type="fractalNoise" baseFrequency="0.045 0.03" numOctaves="2" seed="17" result="noise" />
    <feDisplacementMap in="SourceGraphic" in2="noise" scale="6" xChannelSelector="G" yChannelSelector="R" />
  </filter>
</svg>

<header class="site-header" bind:offsetHeight={headerHeight}>
  <div class="inner">
    <a class="brand" href={resolve('/')} title="where.is">
      <Mark label="where.is" class="mark" />
    </a>
    <nav>
      <form class="locales" method="POST" action={resolve('/locale')} aria-label={t('nav.language')}>
        <button type="submit" name="locale" value="en" lang="en" disabled={data.locale === 'en'}>EN</button>
        <button type="submit" name="locale" value="de" lang="de" disabled={data.locale === 'de'}>DE</button>
      </form>
      <!-- Both ways are in the markup and the stylesheet shows the one that leads out of the current theme,
           since with the choice left to the system the server can't know which that is -->
      <form class="themes" method="POST" action={resolve('/theme')} aria-label={t('nav.theme')} onsubmit={switchTheme}>
        <button class="to-dark" type="submit" name="theme" value="dark" title={t('nav.toDark')} aria-label={t('nav.toDark')}>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M13.6 9.8A6 6 0 0 1 6.2 2.4 6 6 0 1 0 13.6 9.8Z" />
          </svg>
        </button>
        <button class="to-light" type="submit" name="theme" value="light" title={t('nav.toLight')} aria-label={t('nav.toLight')}>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="8" cy="8" r="3" />
            <path d="M8 .8v2.4M8 12.8v2.4M.8 8h2.4M12.8 8h2.4M2.9 2.9l1.7 1.7M11.4 11.4l1.7 1.7M2.9 13.1l1.7-1.7M11.4 4.6l1.7-1.7" />
          </svg>
        </button>
      </form>
      {#if data.user}
        {#if data.user.role === 'owner'}
          <a href={resolve('/admin')}>{t('nav.admin')}</a>
        {/if}
        <a href={resolve('/me')} title={data.user.email}>{t('nav.passport')}</a>
        <form method="POST" action={resolve('/logout')}>
          <button class="link" type="submit">{t('nav.signOut')}</button>
        </form>
      {:else}
        <a href={resolve('/login')}>{t('nav.signIn')}</a>
      {/if}
    </nav>
  </div>
  {#if data.viewingAs}
    <!-- Inside the header, so it stays in view and counts towards the height the map leaves free -->
    <form class="preview" method="POST" action={resolve('/view-as')}>
      <p>{t(`preview.${data.viewingAs}`)}</p>
      <button type="submit">{t('preview.back')}</button>
    </form>
  {/if}
</header>

<div style:--header-height={headerHeight
  ? `${headerHeight}px`
  : undefined}>
  {@render children()}
</div>

<style lang="scss">
  .filters {
    position: absolute;
  }

  // A strip of airmail red, so there's no mistaking a borrowed pair of eyes for my own
  .preview {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 1rem;
    align-items: center;
    justify-content: center;
    padding: 0.4rem 1rem;
    background: var(--stamp);
    color: var(--paper-light);
    font-family: var(--font-type);
    font-size: 0.9rem;

    p {
      margin: 0;
    }

    button {
      padding: 0.2rem 0.7rem;
      border-color: var(--paper-light);
      color: var(--paper-light);
      font-size: 0.85rem;

      &:hover:not(:disabled) {
        background: var(--paper-light);
        color: var(--stamp);
      }
    }
  }

  .site-header {
    position: sticky;
    top: 0;
    z-index: 10;
    border-bottom: 1.5px dashed var(--line);
    background: color-mix(in srgb, var(--paper) 92%, transparent);
    backdrop-filter: blur(4px);
  }

  .inner {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
    align-items: center;
    justify-content: space-between;
    max-width: 62rem;
    margin: 0 auto;
    padding: 0.6rem 1rem;
  }

  // The mark leans like a stamp and straightens up under the pointer
  .brand {
    display: inline-block;
    color: var(--ink);
    rotate: -6deg;
    transition: rotate 160ms ease-out;

    :global(.mark) {
      display: block;
      width: 2.1rem;
      height: 2.1rem;
    }

    &:hover {
      rotate: 0deg;
    }
  }

  nav {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 1rem;
    align-items: center;
    font-size: 0.95rem;

    form {
      margin: 0;
    }
  }

  .locales {
    display: flex;
    gap: 0.3rem;

    button {
      padding: 0.1rem 0.4rem;
      border-width: 1px;
      border-style: dashed;
      font-size: 0.75rem;
      rotate: 2deg;

      &:first-child {
        rotate: -2deg;
      }

      // The current language reads as inked rather than greyed out
      &:disabled {
        border-style: solid;
        background: var(--ink);
        color: var(--paper-light);
        opacity: 1;
      }
    }
  }

  .themes button {
    place-items: center;
    width: 1.45rem;
    height: 1.45rem;
    padding: 0;
    border-width: 1px;
    border-style: dashed;
    border-radius: 50%;
    rotate: -4deg;

    svg {
      width: 0.85rem;
      height: 0.85rem;
      fill: currentColor;
      stroke: currentColor;
      stroke-width: 1.4;
      stroke-linecap: round;
    }
  }

  .to-dark {
    display: var(--hide-by-night, inline-grid);
  }

  .to-light {
    display: var(--hide-by-day, inline-grid);
  }

  @media (prefers-reduced-motion: reduce) {
    .brand {
      transition: none;
    }
  }

  .link {
    padding: 0;
    border: 0;
    font-family: var(--font-body);
    font-size: inherit;
    letter-spacing: normal;
    text-decoration: underline;
    text-decoration-color: var(--stamp);
    text-decoration-thickness: 1px;
    text-underline-offset: 0.2em;

    &:hover:not(:disabled) {
      background: none;
      color: var(--stamp);
    }
  }
</style>
