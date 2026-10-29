<script lang="ts">
  import type { LayoutProps } from './$types'
  import { resolve } from '$app/paths'
  import favicon from '#lib/assets/favicon.svg'
  import { setI18n } from '#lib/i18n/context.ts'
  import '../app.scss'

  const { children, data }: LayoutProps = $props()

  const { t } = setI18n(() => data.locale)

  let headerHeight = $state(0)
</script>

<svelte:head>
  <link rel="icon" href={favicon} />
</svelte:head>

<header class="site-header" bind:offsetHeight={headerHeight}>
  <div class="inner">
    <a class="brand" href={resolve('/')}>where.is</a>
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
</header>

<div style:--header-height={headerHeight
  ? `${headerHeight}px`
  : undefined}>
  {@render children()}
</div>

<style lang="scss">
  .site-header {
    position: sticky;
    top: 0;
    z-index: 10;
    border-bottom: 1.5px dashed var(--line);
    background: rgb(243 234 216 / 92%);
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

  .brand {
    display: inline-block;
    padding: 0.05rem 0.45rem;
    border: 2px solid var(--stamp);
    border-radius: 5px;
    color: var(--stamp);
    font-family: var(--font-type);
    font-size: 1.35rem;
    letter-spacing: 0.03em;
    text-decoration: none;
    rotate: -2deg;

    &:hover {
      background: var(--stamp);
      color: var(--paper-light);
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
