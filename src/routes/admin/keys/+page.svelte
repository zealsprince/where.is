<script lang="ts">
  import type { PageProps } from './$types'
  import Empty from '#lib/components/Empty.svelte'
  import Postdate from '#lib/components/Postdate.svelte'
  import ToolGlyph from '#lib/components/ToolGlyph.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  const { data, form }: PageProps = $props()
  const { t, formatDate } = useI18n()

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
    <div class="fresh torn">
      <p>{t('admin.keys.keyReady')}</p>
      <input readonly value={form.key} aria-label={t('admin.keys.name')} onfocus={event => event.currentTarget.select()} />
    </div>
  {/if}

  <form method="POST" action="?/create" class="form">
    <div class="field">
      <label for="key-name">{t('admin.keys.name')}</label>
      <div class="joined">
        <input id="key-name" name="name" value={form?.name ?? ''} />
        <button type="submit">{t('admin.keys.create')}</button>
      </div>
    </div>
    {#if form?.error}
      <p role="alert">{form.error}</p>
    {/if}
  </form>

  <h2>{t('admin.keys.all')}</h2>
  {#if data.keys.length}
    <ul class="ledger">
      {#each data.keys as key (key.id)}
        <li class:revoked={Boolean(key.revokedAt)}>
          <div class="card-body">
            <span class="name"><ToolGlyph tool="key" /><strong>{key.name}</strong></span>
            <p class="dates">
              <Postdate text={t('admin.keys.created', {
                date: formatDate(key.createdAt),
              })} datetime={key.createdAt} />
              {#if key.revokedAt}
                <Postdate tone="stamp" text={t('admin.keys.revoked', {
                  date: formatDate(key.revokedAt),
                })} datetime={key.revokedAt} />
              {:else if key.lastUsedAt}
                <Postdate tone="ink" text={t('admin.keys.lastUsed', {
                  date: formatDate(key.lastUsedAt),
                })} datetime={key.lastUsedAt} />
              {:else}
                <Postdate text={t('admin.keys.neverUsed')} />
              {/if}
            </p>
          </div>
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
    <Empty glyph="key" text={t('admin.keys.empty')}>{t('admin.keys.emptyAdd')}</Empty>
  {/if}
</main>

<style lang="scss">
  @use 'styles/type';

  // The key just made, laid on top of the page until I leave it
  .fresh {
    display: grid;
    gap: 0.6rem;
    margin: 0 0 1.5rem;
    padding: 0.9rem 1rem;

    p {
      margin: 0;
    }

    input {
      @include type.control-small;
    }
  }

  .name {
    display: inline-flex;
    gap: 0.5rem;
    align-items: center;
    overflow-wrap: anywhere;

    :global(.tool-glyph) {
      flex: none;
      color: var(--sepia);
    }
  }

  .dates {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 0.75rem;
  }

  .revoked .card-body {
    opacity: 0.75;
  }
</style>
