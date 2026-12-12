<script lang="ts">
  import type { PageProps } from './$types'
  import Empty from '#lib/components/Empty.svelte'
  import Flag from '#lib/components/Flag.svelte'
  import More from '#lib/components/form/More.svelte'
  import Where from '#lib/components/form/Where.svelte'
  import Postdate from '#lib/components/Postdate.svelte'
  import Stamp from '#lib/components/Stamp.svelte'
  import ToolGlyph from '#lib/components/ToolGlyph.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  const { data, form }: PageProps = $props()
  const { t, formatDate } = useI18n()

  // Submitted values come back only when that form failed, otherwise the fields show what's stored
  const failed = (scope: string) => form?.scope === scope && form.error
    ? form
    : null

  function confirmed(event: SubmitEvent, question: string) {
    // eslint-disable-next-line no-alert -- a native prompt is enough to guard it
    if (!confirm(question))
      event.preventDefault()
  }
</script>

<svelte:head>
  <title>{t('admin.homes.title')}</title>
</svelte:head>

{#snippet status(scope: string)}
  {#if form?.scope === scope}
    {#if form.error}
      <p role="alert">{form.error}</p>
    {:else if form.saved}
      <p role="status">{t('admin.trips.saved')}</p>
      {#if form.geocodeFailed}
        <p role="status">{t('admin.trips.geocodeFailed')}</p>
      {/if}
    {/if}
  {/if}
{/snippet}

<!-- Where it is and since when. The map position folds away, since the lookup usually finds it -->
{#snippet homeFields(values: { name?: string | null, country?: string | null, lat?: string | number | null, lng?: string | number | null, since?: string | null }, creating: boolean, held: boolean, submit: string)}
  <div class="form-row">
    <label class="grow">
      {t('admin.someday.fields.name')}
      <input name="name" required value={values.name ?? ''} />
    </label>
    <label class="grow">
      {t('admin.someday.fields.country')}
      <input name="country" value={values.country ?? ''} />
    </label>
  </div>
  <More label={t('form.onTheMap')} open={held && Boolean(values.lat || values.lng)}>
    <Where values={[values.lat, values.lng]} />
    {#if creating}
      <p class="hint">{t('admin.someday.coordinatesHint')}</p>
    {/if}
  </More>
  <div class="form-foot">
    <label>
      {t('admin.homes.since')}
      <input name="since" type="date" required value={values.since ?? ''} />
    </label>
    <div class="form-actions">
      <button type="submit">{submit}</button>
    </div>
  </div>
{/snippet}

<main class="page split">
  <h1>{t('admin.homes.title')}</h1>
  <p class="muted">{t('admin.homes.intro')}</p>

  <section>
    <h2>{t('admin.homes.all')}</h2>
    {#if data.homes.length}
      <ul class="ledger">
        {#each data.homes as home (home.id)}
          {@const scope = `home-${home.id}`}
          <li style:--tools={2}>
            <div class="card-body">
              <div class="card-head">
                <span><strong>{home.name}</strong>{#if home.country}, {home.country}<Flag country={home.country} />{/if}</span>
                {#if home.id === data.currentId}
                  <Stamp size="small" tone="ink" tilt={-2}>{t('admin.homes.current')}</Stamp>
                {/if}
              </div>
              <p><Postdate text={t('admin.homes.sinceDate', {
                date: formatDate(home.since),
              })} datetime={home.since} /></p>
            </div>
            {@render status(scope)}
            <form method="POST" action="?/delete" class="card-tool" onsubmit={event => confirmed(event, t('admin.homes.confirmDelete', { name: home.name }))}>
              <input type="hidden" name="id" value={home.id} />
              <button type="submit" class="glyph-button danger" title={t('admin.homes.deleteHome', { name: home.name })} aria-label={t('admin.homes.deleteHome', { name: home.name })}>
                <ToolGlyph tool="remove" />
              </button>
            </form>
            <details class="card-panel" open={Boolean(failed(scope))}>
              <summary class="glyph-button card-tool" style:--slot={1} title={t('admin.homes.editHome', { name: home.name })} aria-label={t('admin.homes.editHome', { name: home.name })}>
                <ToolGlyph tool="edit" />
              </summary>
              <form method="POST" action="?/update" class="form compact">
                <input type="hidden" name="id" value={home.id} />
                {@render homeFields(failed(scope) ?? home, false, Boolean(failed(scope)), t('admin.trips.save'))}
              </form>
            </details>
          </li>
        {/each}
      </ul>
    {:else}
      <Empty glyph="house" text={t('admin.homes.empty')}>{t('admin.homes.emptyAdd')}</Empty>
    {/if}
  </section>

  <section>
    <h2>{t('admin.homes.new')}</h2>
    <form method="POST" action="?/create" class="form">
      {@render status('newHome')}
      {@render homeFields(failed('newHome') ?? {}, true, true, t('admin.homes.create'))}
    </form>
  </section>
</main>
