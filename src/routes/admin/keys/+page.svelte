<script lang="ts">
  import type { PageProps } from './$types'
  import ToolGlyph from '#lib/components/ToolGlyph.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  const { data, form }: PageProps = $props()
  const { t, formatDate } = useI18n()

  function status(key: PageProps['data']['keys'][number]) {
    if (key.revokedAt) {
      return t('admin.keys.revoked', {
        date: formatDate(key.revokedAt),
      })
    }
    return key.lastUsedAt
      ? t('admin.keys.lastUsed', {
          date: formatDate(key.lastUsedAt),
        })
      : t('admin.keys.neverUsed')
  }

  function confirmed(event: SubmitEvent, question: string) {
    // eslint-disable-next-line no-alert -- a native prompt is enough to guard it
    if (!confirm(question))
      event.preventDefault()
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

  <form method="POST" action="?/create" class="form">
    <label>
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
    <ul class="ledger">
      {#each data.keys as key (key.id)}
        <li>
          <strong>{key.name}</strong>, {t('admin.keys.created', {
            date: formatDate(key.createdAt),
          })}. {status(key)}
          {#if !key.revokedAt}
            <form method="POST" action="?/revoke" class="card-tool" onsubmit={event => confirmed(event, t('admin.keys.confirmRevoke', { name: key.name }))}>
              <input type="hidden" name="id" value={key.id} />
              <button type="submit" class="glyph-button danger" title={t('admin.keys.revokeKey', { name: key.name })} aria-label={t('admin.keys.revokeKey', { name: key.name })}>
                <ToolGlyph tool="remove" />
              </button>
            </form>
          {/if}
        </li>
      {/each}
    </ul>
  {:else}
    <p>{t('admin.keys.empty')}</p>
  {/if}
</main>
