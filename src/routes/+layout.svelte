<script lang="ts">
  import type { LayoutProps } from './$types'
  import { asset, resolve } from '$app/paths'
  import favicon from '#lib/assets/favicon.svg?no-inline'
  import Mark from '#lib/components/postal/Mark.svelte'
  import { setI18n } from '#lib/i18n/context.ts'
  import '../app.scss'

  const { children, data }: LayoutProps = $props()

  const { t } = setI18n(() => data.locale)

  let headerHeight = $state(0)
</script>

<svelte:head>
  <link rel="icon" href={favicon} />
  <link rel="apple-touch-icon" href={asset('apple-touch-icon.png')} />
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
