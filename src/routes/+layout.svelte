<script lang="ts">
  import type { LayoutProps } from './$types'
  import { resolve } from '$app/paths'
  import favicon from '#lib/assets/favicon.svg'

  const { children, data }: LayoutProps = $props()
</script>

<svelte:head>
  <link rel="icon" href={favicon} />
</svelte:head>

<header style="display: flex; flex-wrap: wrap; gap: 1rem; align-items: center; justify-content: space-between; max-width: 40rem; margin: 0 auto; padding: 1rem;">
  <a href={resolve('/')}>where.is</a>
  <nav style="display: flex; gap: 1rem; align-items: center;">
    {#if data.user}
      {#if data.user.role === 'owner'}
        <a href={resolve('/admin')}>Admin</a>
      {/if}
      <span>{data.user.email}</span>
      <form method="POST" action={resolve('/logout')}>
        <button type="submit">Sign out</button>
      </form>
    {:else}
      <a href={resolve('/login')}>Sign in</a>
    {/if}
  </nav>
</header>

{@render children()}
