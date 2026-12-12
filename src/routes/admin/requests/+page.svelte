<script lang="ts">
  import type { PageProps } from './$types'
  import Empty from '#lib/components/Empty.svelte'
  import Person from '#lib/components/Person.svelte'
  import Postdate from '#lib/components/Postdate.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  const { data, form }: PageProps = $props()
  const { t, formatDate, formatRelative } = useI18n()

  // The ones I've answered, folded away under how many there are
  const answered = $derived([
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
  ].filter(group => group.requests.length))
</script>

<svelte:head>
  <title>{t('admin.requests.title')}</title>
</svelte:head>

<main class="page wide">
  <h1>{t('admin.requests.title')}</h1>

  {#if form?.approved}
    <p role="status">{t('admin.requests.approvedNotice', { email: form.approved })}</p>
  {/if}
  {#if form?.error}
    <p role="alert">{form.error}</p>
  {/if}

  <h2>{t('admin.requests.pending')}</h2>
  {#if data.pending.length}
    <ul class="ledger knocks">
      {#each data.pending as request (request.id)}
        <li>
          <div class="card-body">
            <div class="card-head">
              <Person email={request.email} />
              <Postdate tone="ink" text={t('admin.requests.asked', {
                when: formatRelative(request.createdAt, data.now),
              })} datetime={request.createdAt} />
            </div>
            {#if request.message}
              <blockquote>{request.message}</blockquote>
            {/if}
            <div class="card-actions">
              <form method="POST" action="?/approve">
                <input type="hidden" name="id" value={request.id} />
                <button type="submit" class="yes">{t('admin.requests.approve')}</button>
              </form>
              <form method="POST" action="?/deny">
                <input type="hidden" name="id" value={request.id} />
                <button type="submit">{t('admin.requests.deny')}</button>
              </form>
            </div>
          </div>
        </li>
      {/each}
    </ul>
  {:else}
    <Empty glyph="bell" text={t('admin.requests.nobody')} />
  {/if}

  {#each answered as group (group.key)}
    <details>
      <summary>{group.title} <span class="count-chip">{group.requests.length}</span></summary>
      <ul class="past plain-list">
        {#each group.requests as request (request.id)}
          <li>
            <span class="what">
              <strong>{request.email}</strong>
              <Postdate text={formatDate(request.decidedAt ?? request.createdAt)} datetime={request.decidedAt ?? request.createdAt} />
              {#if request.message}
                <span class="said">{request.message}</span>
              {/if}
            </span>
            <span class="card-actions">
              <!-- A no can still turn into a yes -->
              {#if request.status === 'denied'}
                <form method="POST" action="?/approve">
                  <input type="hidden" name="id" value={request.id} />
                  <button type="submit">{t('admin.requests.approve')}</button>
                </form>
              {/if}
              <form method="POST" action="?/forget">
                <input type="hidden" name="id" value={request.id} />
                <button type="submit">{t('admin.requests.forget')}</button>
              </form>
            </span>
          </li>
        {/each}
      </ul>
    </details>
  {/each}
</main>

<style lang="scss">
  @use 'styles/type';

  // A card per knock, as many across as fit
  .knocks {
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 21rem), 1fr));
    align-items: start;
    margin-bottom: 2rem;
  }

  // Their own words, set apart from mine
  blockquote {
    margin: 0;
    padding: 0.1rem 0 0.1rem 0.8rem;
    border-left: 2px dashed var(--line);
    color: var(--ink-soft);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  details {
    margin-bottom: 0.75rem;
  }

  .past {
    display: grid;
    gap: 0.5rem;
    max-width: 46rem;
    margin: 0.75rem 0 1.25rem;

    li {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1rem;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 0.5rem;
      border-bottom: 1.5px dashed var(--line);

      @include type.body-small;
    }
  }

  .what {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    gap: 0.3rem 0.75rem;
    align-items: center;
    min-width: 12rem;

    strong {
      overflow-wrap: anywhere;
    }
  }

  .said {
    flex-basis: 100%;
    color: var(--ink-soft);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
</style>
