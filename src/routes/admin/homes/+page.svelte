<script lang="ts">
  import type { PageProps } from './$types'
  import Flag from '#lib/components/Flag.svelte'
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

{#snippet homeFields(values: { name?: string | null, country?: string | null, lat?: string | number | null, lng?: string | number | null, since?: string | null }, creating: boolean)}
  <label>
    {t('admin.someday.fields.name')}
    <input name="name" required value={values.name ?? ''} />
  </label>
  <label>
    {t('admin.someday.fields.country')}
    <input name="country" value={values.country ?? ''} />
  </label>
  <label>
    {t('admin.homes.since')}
    <input name="since" type="date" required value={values.since ?? ''} />
  </label>
  <label>
    {t('admin.trips.fields.lat')}
    <input name="lat" type="number" step="any" min="-90" max="90" value={values.lat ?? ''} />
  </label>
  <label>
    {t('admin.trips.fields.lng')}
    <input name="lng" type="number" step="any" min="-180" max="180" value={values.lng ?? ''} />
  </label>
  {#if creating}
    <small>{t('admin.someday.coordinatesHint')}</small>
  {/if}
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
              <form method="POST" action="?/update" class="form">
                <input type="hidden" name="id" value={home.id} />
                {@render homeFields(failed(scope) ?? home, false)}
                <button type="submit">{t('admin.trips.save')}</button>
              </form>
            </details>
          </li>
        {/each}
      </ul>
    {:else}
      <p>{t('admin.homes.empty')}</p>
    {/if}
  </section>

  <section>
    <h2>{t('admin.homes.new')}</h2>
    <form method="POST" action="?/create" class="form">
      {@render homeFields(failed('newHome') ?? {}, true)}
      {@render status('newHome')}
      <button type="submit">{t('admin.homes.create')}</button>
    </form>
  </section>
</main>
