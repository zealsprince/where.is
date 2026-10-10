<script lang="ts">
  import type { PageProps } from './$types'
  import { useI18n } from '#lib/i18n/context.ts'

  const { data, form }: PageProps = $props()
  const { t, formatDate } = useI18n()

  const groups = $derived([
    {
      key: 'pending',
      title: t('admin.requests.pending'),
      requests: data.pending,
    },
    {
      key: 'approved',
      title: t('admin.requests.approved'),
      requests: data.approved,
    },
    {
      key: 'denied',
      title: t('admin.requests.denied'),
      requests: data.denied,
    },
  ])
</script>

<svelte:head>
  <title>{t('admin.requests.title')}</title>
</svelte:head>

<main style="max-width: 40rem; margin: 0 auto; padding: 1rem;">
  <h1>{t('admin.requests.title')}</h1>

  {#if form?.approved}
    <p>{t('admin.requests.approvedNotice', { email: form.approved })}</p>
  {/if}
  {#if form?.error}
    <p role="alert">{form.error}</p>
  {/if}

  {#each groups as group (group.key)}
    <h2>{group.title}</h2>
    {#if group.requests.length}
      <ul>
        {#each group.requests as request (request.id)}
          <li>
            <strong>{request.email}</strong>, {formatDate(request.createdAt.slice(0, 10))}
            {#if request.message}
              <p style="white-space: pre-wrap;">{request.message}</p>
            {/if}
            {#if request.status !== 'approved'}
              <form method="POST" action="?/approve" style="display: inline;">
                <input type="hidden" name="id" value={request.id} />
                <button type="submit">{t('admin.requests.approve')}</button>
              </form>
            {/if}
            {#if request.status === 'pending'}
              <form method="POST" action="?/deny" style="display: inline;">
                <input type="hidden" name="id" value={request.id} />
                <button type="submit">{t('admin.requests.deny')}</button>
              </form>
            {/if}
          </li>
        {/each}
      </ul>
    {:else}
      <p>{t('admin.requests.none')}</p>
    {/if}
  {/each}
</main>
