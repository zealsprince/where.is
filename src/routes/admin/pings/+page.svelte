<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import Stamp from '#lib/components/Stamp.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  const { data, form }: PageProps = $props()
  const { t, formatDate } = useI18n()

  const visibilities = ['public', 'guests', 'private'] as const

  // Submitted values come back only when that form failed, otherwise the fields show what's stored
  const failed = (scope: string) => form?.scope === scope && form.error
    ? form
    : null
</script>

<svelte:head>
  <title>{t('admin.pings.title')}</title>
</svelte:head>

{#snippet status(scope: string)}
  {#if form?.scope === scope}
    {#if form.error}
      <p role="alert">{form.error}</p>
    {:else if form.saved}
      <p role="status">{t('admin.trips.saved')}</p>
    {/if}
  {/if}
{/snippet}

{#snippet pingFields(values: { place?: string | null, country?: string | null, lat?: string | number | null, lng?: string | number | null, note?: string | null, pingedAt?: string | null, tripId?: string | number | null, visibility?: string | null }, creating: boolean)}
  <label>
    {t('admin.pings.fields.place')}
    <input name="place" required value={values.place ?? ''} />
  </label>
  <label>
    {t('admin.pings.fields.country')}
    <input name="country" value={values.country ?? ''} />
  </label>
  <label>
    {t('admin.trips.fields.lat')}
    <input name="lat" type="number" step="any" min="-90" max="90" required={!creating} value={values.lat ?? ''} />
  </label>
  <label>
    {t('admin.trips.fields.lng')}
    <input name="lng" type="number" step="any" min="-180" max="180" required={!creating} value={values.lng ?? ''} />
  </label>
  {#if creating}
    <small>{t('admin.pings.coordinatesHint')}</small>
  {/if}
  <label>
    {t('admin.pings.fields.note')}
    <textarea name="note" rows="2">{values.note ?? ''}</textarea>
  </label>
  <label>
    {t('admin.pings.fields.pingedAt')}
    <input name="pingedAt" type="datetime-local" value={values.pingedAt ?? ''} />
  </label>
  <label>
    {t('admin.pings.fields.trip')}
    <select name="tripId">
      <option value="" selected={!values.tripId}>{t('admin.pings.noTrip')}</option>
      {#each data.trips as trip (trip.id)}
        <option value={trip.id} selected={String(trip.id) === String(values.tripId ?? '')}>{trip.title}</option>
      {/each}
    </select>
  </label>
  <label>
    {t('admin.trips.fields.visibility')}
    <select name="visibility">
      {#each visibilities as visibility (visibility)}
        <option value={visibility} selected={visibility === (values.visibility || 'guests')}>{t(`admin.trips.visibility.${visibility}`)}</option>
      {/each}
    </select>
  </label>
{/snippet}

<main class="page">
  <p><a href={resolve('/admin')}>{t('admin.title')}</a></p>
  <h1>{t('admin.pings.title')}</h1>

  <section>
    <h2>{t('admin.pings.new')}</h2>
    <form method="POST" action="?/create" class="form">
      {@render pingFields(failed('newPing') ?? { pingedAt: data.now }, true)}
      {@render status('newPing')}
      <button type="submit">{t('admin.pings.create')}</button>
    </form>
  </section>

  <section>
    <h2>{t('admin.pings.all')}</h2>
    {#if data.pings.length}
      <ul class="pings">
        {#each data.pings as ping (ping.id)}
          {@const scope = `ping-${ping.id}`}
          <li>
            <strong>{ping.place}</strong>{#if ping.country}, {ping.country}{/if}
            <Stamp size="small" tone={ping.visibility === 'public'
              ? 'ink'
              : 'stamp'} tilt={-2}>{t(`admin.trips.visibility.${ping.visibility}`)}</Stamp>
            <br /><time datetime={ping.pingedAt}>{formatDate(ping.pingedAt.slice(0, 10))} {ping.pingedAt.slice(11)}</time>
            {#if ping.tripTitle}
              ({ping.tripTitle})
            {/if}
            {#if ping.note}
              <br />{ping.note}
            {/if}
            {@render status(scope)}
            <form method="POST" action="?/delete">
              <input type="hidden" name="id" value={ping.id} />
              <button type="submit">{t('admin.trips.delete')}</button>
            </form>
            <details open={Boolean(failed(scope))}>
              <summary>{t('admin.trips.edit')}</summary>
              <form method="POST" action="?/update" class="form">
                <input type="hidden" name="id" value={ping.id} />
                {@render pingFields(failed(scope) ?? ping, false)}
                <button type="submit">{t('admin.trips.save')}</button>
              </form>
            </details>
          </li>
        {/each}
      </ul>
    {:else}
      <p>{t('admin.pings.empty')}</p>
    {/if}
  </section>
</main>

<style lang="scss">
  .pings {
    display: grid;
    gap: 1.25rem;

    form {
      margin-top: 0.5rem;
    }
  }
</style>
