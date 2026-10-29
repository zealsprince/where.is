<script lang="ts">
  import type { PageProps } from './$types'
  import { useI18n } from '#lib/i18n/context.ts'

  const { data, form }: PageProps = $props()
  const { t, formatDate } = useI18n()

  const day = (timestamp: string) => formatDate(timestamp.slice(0, 10))

  function status(key: PageProps['data']['keys'][number]) {
    if (key.revokedAt) {
      return t('admin.keys.revoked', {
        date: day(key.revokedAt),
      })
    }
    return key.lastUsedAt
      ? t('admin.keys.lastUsed', {
          date: day(key.lastUsedAt),
        })
      : t('admin.keys.neverUsed')
  }
</script>

<svelte:head>
  <title>{t('admin.keys.title')}</title>
</svelte:head>

<main class="page">
  <h1>{t('admin.keys.title')}</h1>

  {#if form?.key}
    <p>{t('admin.keys.keyReady')}</p>
    <p><input readonly value={form.key} style="width: 100%;" onfocus={event => event.currentTarget.select()} /></p>
  {/if}

  <form method="POST" action="?/create" style="display: grid; gap: 0.75rem;">
    <label style="display: grid; gap: 0.25rem;">
      {t('admin.keys.name')}
      <input name="name" value={form?.name ?? ''} />
    </label>
    {#if form?.error}
      <p role="alert">{form.error}</p>
    {/if}
    <button type="submit">{t('admin.keys.create')}</button>
  </form>

  <h2>{t('admin.keys.all')}</h2>
  {#if data.keys.length}
    <ul>
      {#each data.keys as key (key.id)}
        <li>
          <strong>{key.name}</strong>, {t('admin.keys.created', {
            date: day(key.createdAt),
          })}. {status(key)}
          {#if !key.revokedAt}
            <form method="POST" action="?/revoke" style="display: inline;">
              <input type="hidden" name="id" value={key.id} />
              <button type="submit">{t('admin.keys.revoke')}</button>
            </form>
          {/if}
        </li>
      {/each}
    </ul>
  {:else}
    <p>{t('admin.keys.empty')}</p>
  {/if}
</main>
