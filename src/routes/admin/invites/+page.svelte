<script lang="ts">
  import type { PageProps } from './$types'
  import { useI18n } from '#lib/i18n/context.ts'

  const { data, form }: PageProps = $props()
  const { t, formatDate } = useI18n()

  const day = (timestamp: string) => formatDate(timestamp.slice(0, 10))

  function status(invite: PageProps['data']['invites'][number]) {
    if (invite.usedAt) {
      return t('admin.invites.usedBy', {
        who: invite.usedBy ?? t('admin.invites.someone'),
        date: day(invite.usedAt),
      })
    }
    if (invite.expiresAt && invite.expiresAt <= data.now) {
      return t('admin.invites.expired', {
        date: day(invite.expiresAt),
      })
    }
    return invite.expiresAt
      ? t('admin.invites.openUntil', {
          date: day(invite.expiresAt),
        })
      : t('admin.invites.openForever')
  }
</script>

<svelte:head>
  <title>{t('admin.invites.title')}</title>
</svelte:head>

<main style="max-width: 40rem; margin: 0 auto; padding: 1rem;">
  <h1>{t('admin.invites.title')}</h1>

  {#if form?.inviteUrl}
    <p>{t('admin.invites.linkReady')}</p>
    <p><input readonly value={form.inviteUrl} style="width: 100%;" onfocus={event => event.currentTarget.select()} /></p>
  {/if}

  <form method="POST" action="?/create" style="display: grid; gap: 0.75rem;">
    <label style="display: grid; gap: 0.25rem;">
      {t('admin.invites.note')}
      <input name="note" value={form?.note ?? ''} />
    </label>
    <label style="display: grid; gap: 0.25rem;">
      {t('admin.invites.days')}
      <input name="days" type="number" min="1" step="1" value={form?.days ?? ''} />
    </label>
    {#if form?.error}
      <p role="alert">{form.error}</p>
    {/if}
    <button type="submit">{t('admin.invites.create')}</button>
  </form>

  <h2>{t('admin.invites.all')}</h2>
  {#if data.invites.length}
    <ul>
      {#each data.invites as invite (invite.id)}
        <li>
          <strong>{invite.note ?? t('admin.invites.noNote')}</strong>, {t('admin.invites.created', {
            date: day(invite.createdAt),
          })}. {status(invite)}
          {#if !invite.usedAt && !(invite.expiresAt && invite.expiresAt <= data.now)}
            <form method="POST" action="?/revoke" style="display: inline;">
              <input type="hidden" name="id" value={invite.id} />
              <button type="submit">{t('admin.invites.revoke')}</button>
            </form>
          {/if}
        </li>
      {/each}
    </ul>
  {:else}
    <p>{t('admin.invites.empty')}</p>
  {/if}
</main>
