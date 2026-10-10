<script lang="ts">
  import type { LayoutProps } from './$types'
  import { resolve } from '$app/paths'
  import favicon from '#lib/assets/favicon.svg'
  import { setI18n } from '#lib/i18n/context.ts'

  const { children, data }: LayoutProps = $props()

  const { t } = setI18n(() => data.locale)
</script>

<svelte:head>
  <link rel="icon" href={favicon} />
</svelte:head>

<header style="display: flex; flex-wrap: wrap; gap: 1rem; align-items: center; justify-content: space-between; max-width: 40rem; margin: 0 auto; padding: 1rem;">
  <a href={resolve('/')}>where.is</a>
  <nav style="display: flex; gap: 1rem; align-items: center;">
    <form method="POST" action={resolve('/locale')}>
      <button type="submit" name="locale" value="en" lang="en" disabled={data.locale === 'en'}>EN</button>
      <button type="submit" name="locale" value="de" lang="de" disabled={data.locale === 'de'}>DE</button>
    </form>
    {#if data.user}
      {#if data.user.role === 'owner'}
        <a href={resolve('/admin')}>{t('nav.admin')}</a>
      {/if}
      <span>{data.user.email}</span>
      <form method="POST" action={resolve('/logout')}>
        <button type="submit">{t('nav.signOut')}</button>
      </form>
    {:else}
      <a href={resolve('/login')}>{t('nav.signIn')}</a>
    {/if}
  </nav>
</header>

{@render children()}
