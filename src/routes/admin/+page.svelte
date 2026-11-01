<script lang="ts">
  import { resolve } from '$app/paths'
  import { useI18n } from '#lib/i18n/context.ts'

  const { t } = useI18n()
</script>

<svelte:head>
  <title>{t('admin.title')}</title>
</svelte:head>

<main class="page">
  <h1>{t('admin.title')}</h1>
  <ul>
    <li><a href={resolve('/admin/trips')}>{t('admin.trips.title')}</a></li>
    <li><a href={resolve('/admin/pings')}>{t('admin.pings.title')}</a></li>
    <li><a href={resolve('/admin/someday')}>{t('admin.someday.title')}</a></li>
    <li><a href={resolve('/admin/invites')}>{t('admin.invites.title')}</a></li>
    <li><a href={resolve('/admin/keys')}>{t('admin.keys.title')}</a></li>
    <li><a href={resolve('/admin/requests')}>{t('admin.requests.title')}</a></li>
    <li><a href={resolve('/admin/notifications')}>{t('admin.notifications.title')}</a></li>
  </ul>
</main>
