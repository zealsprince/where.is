<script lang="ts">
  import type { PageProps } from './$types'
  import Empty from '#lib/components/Empty.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  const { data, form }: PageProps = $props()
  const { t } = useI18n()

  const time = (timestamp: string) => timestamp.slice(0, 16).replace('T', ' ')
</script>

<svelte:head>
  <title>{t('admin.notifications.title')}</title>
</svelte:head>

<main class="page wide">
  <h1>{t('admin.notifications.title')}</h1>

  <form method="POST" action="?/send">
    <button type="submit">{t('admin.notifications.sendNow')}</button>
  </form>
  {#if form}
    <p role="status">{t('admin.notifications.result', { sent: form.sent, failed: form.failed })}</p>
  {/if}

  {#if data.rows.length}
    <div class="table">
      <table>
        <thead>
          <tr>
            <th>{t('admin.notifications.columns.user')}</th>
            <th>{t('admin.notifications.columns.kind')}</th>
            <th>{t('admin.notifications.columns.trip')}</th>
            <th>{t('admin.notifications.columns.count')}</th>
            <th>{t('admin.notifications.columns.created')}</th>
            <th>{t('admin.notifications.columns.sent')}</th>
            <th>{t('admin.notifications.columns.attempts')}</th>
            <th>{t('admin.notifications.columns.error')}</th>
          </tr>
        </thead>
        <tbody>
          {#each data.rows as row (row.id)}
            <tr>
              <td>{row.email}</td>
              <td>{t(`admin.notifications.kinds.${row.kind}`)}</td>
              <td>{row.trip ?? ''}</td>
              <td>{row.count}</td>
              <td><time datetime={row.createdAt}>{time(row.createdAt)}</time></td>
              <td>
                {#if row.sentAt}
                  <time datetime={row.sentAt}>{time(row.sentAt)}</time>
                {:else}
                  {t('admin.notifications.notSent')}
                {/if}
              </td>
              <td>{row.attempts}</td>
              <td class="error">{row.lastError ?? ''}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {:else}
    <Empty size="page" glyph="postcard" text={t('admin.notifications.empty')} />
  {/if}
</main>

<style lang="scss">
  @use 'styles/type';

  .table {
    margin-top: 1.5rem;
    overflow-x: auto;
  }

  table {
    width: 100%;
    border-collapse: collapse;

    @include type.body-small;
  }

  th,
  td {
    padding: 0.4rem 0.6rem;
    border-bottom: 1px dashed var(--line);
    text-align: left;
    vertical-align: top;
  }

  th {
    @include type.label;

    white-space: nowrap;
  }

  time {
    white-space: nowrap;
  }

  .error {
    color: var(--stamp);
    overflow-wrap: anywhere;
  }
</style>
