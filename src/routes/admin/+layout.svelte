<script lang="ts">
  import type { LayoutProps } from './$types'
  import { resolve } from '$app/paths'
  import { page } from '$app/state'
  import { useI18n } from '#lib/i18n/context.ts'

  const { children, data }: LayoutProps = $props()
  const { t } = useI18n()

  const sections = [
    { path: '/admin/trips', label: 'admin.trips.title' },
    { path: '/admin/pings', label: 'admin.pings.title' },
    { path: '/admin/someday', label: 'admin.someday.title' },
    { path: '/admin/homes', label: 'admin.homes.title' },
    { path: '/admin/guests', label: 'admin.guests.title' },
    { path: '/admin/invites', label: 'admin.invites.title' },
    { path: '/admin/requests', label: 'admin.requests.title' },
    { path: '/admin/notifications', label: 'admin.notifications.title' },
    { path: '/admin/keys', label: 'admin.keys.title' },
  ] as const

  const current = (path: string) => page.route.id === path || page.route.id?.startsWith(`${path}/`)
    ? 'page'
    : undefined
</script>

<!-- Index tabs along the top of every admin page -->
<nav class="tabs" aria-label={t('admin.title')}>
  <a href={resolve('/admin')} aria-current={current('/admin') && page.route.id === '/admin'
    ? 'page'
    : undefined}>{t('admin.overview')}</a>
  {#each sections as { path, label } (path)}
    <a href={resolve(path)} aria-current={current(path)}>
      {t(label)}
      {#if path === '/admin/requests' && data.pendingRequests}
        <span class="count">{data.pendingRequests}</span>
      {/if}
    </a>
  {/each}
</nav>

{@render children()}

<style lang="scss">
  .tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 0.4rem;
    max-width: 62rem;
    margin: 0 auto;
    padding: 1rem 1rem 0;
    border-bottom: 1.5px dashed var(--line);
    font-family: var(--font-type);
    font-size: 0.9rem;
  }

  a {
    display: inline-flex;
    gap: 0.4rem;
    align-items: center;
    margin-bottom: -1.5px;
    padding: 0.35rem 0.7rem 0.3rem;
    border: 1.5px solid transparent;
    border-bottom: 0;
    border-radius: 5px 5px 0 0;
    color: var(--ink-soft);
    text-decoration: none;

    &:hover {
      color: var(--stamp);
    }
  }

  // The tab in front: paper to the bottom edge, so it joins the page under it
  [aria-current='page'] {
    border-color: var(--line);
    background: var(--paper-light);
    color: var(--ink);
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
    line-height: 1;
  }
</style>
