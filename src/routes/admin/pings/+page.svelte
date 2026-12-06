<script lang="ts">
  import type { PageProps } from './$types'
  import { onMount } from 'svelte'
  import Stamp from '#lib/components/Stamp.svelte'
  import { localInput } from '#lib/datetime.ts'
  import { useI18n } from '#lib/i18n/context.ts'

  const { data, form }: PageProps = $props()
  const { t, formatDate } = useI18n()

  const visibilities = ['public', 'guests', 'private'] as const

  // Submitted values come back only when that form failed, otherwise the fields show what's stored
  const failed = (scope: string) => form?.scope === scope && form.error
    ? form
    : null

  // Two decimals is about a kilometre: the part of town, never the building I'm sleeping in
  const PRECISION = 2

  let hydrated = $state(false)
  let locating = $state(false)
  let locateError = $state('')

  onMount(() => {
    hydrated = true
  })

  // Times show in the browser's zone once it's there to ask, since that's the zone I'm standing in
  const wallClock = (ping: { pingedAt: string, pingedAtIso: string }) => hydrated
    ? localInput(ping.pingedAtIso)
    : ping.pingedAt

  const field = (form: HTMLFormElement, name: string) => form.elements.namedItem(name) as HTMLInputElement

  // Sent next to the zoneless time so the server reads it in my zone. Taken from the entered time, which gets daylight saving right
  function stampOffset(event: SubmitEvent) {
    const form = event.currentTarget as HTMLFormElement
    const when = field(form, 'pingedAt').value

    field(form, 'utcOffset').value = when
      ? String(new Date(when).getTimezoneOffset())
      : ''
  }

  function checkInHere(event: MouseEvent) {
    const form = (event.currentTarget as HTMLButtonElement).form!
    locating = true
    locateError = ''

    navigator.geolocation.getCurrentPosition(({ coords }) => {
      field(form, 'lat').value = coords.latitude.toFixed(PRECISION)
      field(form, 'lng').value = coords.longitude.toFixed(PRECISION)
      form.requestSubmit()
    }, (error) => {
      locating = false
      locateError = t(error.code === error.PERMISSION_DENIED
        ? 'admin.pings.locationDenied'
        : 'admin.pings.locationFailed')
    }, { timeout: 15000, maximumAge: 60000 })
  }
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
    <input name="place" required={!creating} value={values.place ?? ''} />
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
  <input type="hidden" name="utcOffset" />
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

<main class="page split">
  <h1>{t('admin.pings.title')}</h1>
  <p class="intro">{t('admin.pings.intro')}</p>

  <section>
    <h2>{t('admin.pings.new')}</h2>
    <form method="POST" action="?/create" class="form" onsubmit={stampOffset}>
      {#if hydrated && 'geolocation' in navigator}
        <button type="button" class="here" disabled={locating} onclick={checkInHere}>{locating
          ? t('admin.pings.locating')
          : t('admin.pings.here')}</button>
        {#if locateError}
          <p role="alert">{locateError}</p>
        {/if}
      {/if}
      {@render pingFields(failed('newPing') ?? { tripId: data.underway }, true)}
      {@render status('newPing')}
      <button type="submit">{t('admin.pings.create')}</button>
    </form>
  </section>

  <section>
    <h2>{t('admin.pings.all')}</h2>
    {#if data.pings.length}
      <!-- The boxes beside each check-in below belong to this form -->
      <form method="POST" action="?/build" id="build-trip" class="form build">
        <h3>{t('admin.pings.build')}</h3>
        <p class="hint">{t('admin.pings.buildHint')}</p>
        <label>
          {t('admin.trips.fields.title')}
          <input name="title" required value={failed('buildTrip')?.title ?? ''} />
        </label>
        <label>
          {t('admin.trips.fields.visibility')}
          <select name="visibility">
            {#each visibilities as visibility (visibility)}
              <option value={visibility} selected={visibility === (failed('buildTrip')?.visibility || 'private')}>{t(`admin.trips.visibility.${visibility}`)}</option>
            {/each}
          </select>
        </label>
        {@render status('buildTrip')}
        <button type="submit">{t('admin.pings.buildCreate')}</button>
      </form>
      <ul class="ledger pings">
        {#each data.pings as ping (ping.id)}
          {@const scope = `ping-${ping.id}`}
          {@const when = wallClock(ping)}
          <li>
            <input type="checkbox" name="pingIds" value={ping.id} form="build-trip" aria-label={t('admin.pings.pick', { place: ping.place })} />
            <strong>{ping.place}</strong>{#if ping.country}, {ping.country}{/if}
            <Stamp size="small" tone={ping.visibility === 'public'
              ? 'ink'
              : 'stamp'} tilt={-2}>{t(`admin.trips.visibility.${ping.visibility}`)}</Stamp>
            <br /><time datetime={ping.pingedAtIso}>{formatDate(when.slice(0, 10))} {when.slice(11)}</time>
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
              <form method="POST" action="?/update" class="form" onsubmit={stampOffset}>
                <input type="hidden" name="id" value={ping.id} />
                {@render pingFields(failed(scope) ?? { ...ping, pingedAt: when }, false)}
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
  // The one button I'd reach for on a phone, so it gets a full-width target
  .here {
    justify-self: stretch;
    padding-block: 0.9rem;
    font-size: 1.1rem;
  }

  .build {
    margin: 0 0 1.5rem;
    padding: 1rem;
    border: 1px dashed var(--line);
    border-radius: var(--radius);

    h3 {
      margin: 0;
    }
  }

  .hint {
    margin: 0;
    color: var(--ink-soft);
  }

  .pings {
    display: grid;
    gap: 1.25rem;

    form {
      margin-top: 0.5rem;
    }
  }
</style>
