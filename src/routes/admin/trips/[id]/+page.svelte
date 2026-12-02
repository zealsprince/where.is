<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import Stamp from '#lib/components/Stamp.svelte'
  import TripStamp from '#lib/components/TripStamp.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { INK_NAMES, isMode, MODES, STAMP_SHAPES, tripLook } from '#lib/look.ts'
  import { photoUrl, thumbSize } from '#lib/photos.ts'

  const { data, form }: PageProps = $props()
  const { t, formatDate, formatDateRange } = useI18n()

  const visibilities = ['public', 'guests', 'private'] as const
  const SEGMENT_NAMES = ['out', 'arrive', 'back'] as const
  // A photo is only ever held back further than its trip, so there's no public among these
  const photoVisibilities = ['guests', 'private'] as const

  // Submitted values come back only when that form failed, otherwise the fields show what's stored
  const failed = (scope: string) => form?.scope === scope && form.error
    ? form
    : null

  const stopName = (id: number | null) => data.stops.find(stop => stop.id === id)?.name

  // The pickers start on what's stored and the proof under them follows as I click, before anything is saved
  let ink = $derived(failed('trip')?.ink ?? data.trip.ink ?? '')
  let stamp = $derived(failed('trip')?.stamp ?? data.trip.stamp ?? '')
  let mode = $derived(failed('trip')?.mode ?? data.trip.mode ?? '')
  const look = $derived(tripLook({ id: data.trip.id, ink, stamp, mode }))

  function confirmDelete(event: SubmitEvent) {
    // eslint-disable-next-line no-alert -- a native prompt is enough to guard the cascade
    if (!confirm(t('admin.trips.confirmDelete')))
      event.preventDefault()
  }
</script>

<svelte:head>
  <title>{data.trip.title}</title>
</svelte:head>

{#snippet status(scope: string)}
  {#if form?.scope === scope}
    {#if form.error}
      <p role="alert">{form.error}</p>
    {:else if form.failures?.length}
      {#if form.added}
        <p role="status">{t('admin.trips.photosAdded', { count: form.added })}</p>
      {/if}
      <div role="alert">
        <p>{t('admin.trips.photosFailed')}</p>
        <ul class="failures">
          {#each form.failures as failure, index (index)}
            <li>{failure.name}: {failure.error}</li>
          {/each}
        </ul>
      </div>
    {:else if form.added}
      <p role="status">{t('admin.trips.photosAdded', { count: form.added })}</p>
    {:else if form.geocodeFailed}
      <p role="status">{t('admin.trips.geocodeFailed')}</p>
    {:else if form.saved}
      <p role="status">{t('admin.trips.saved')}</p>
    {/if}
  {/if}
{/snippet}

{#snippet stopFields(values: { name?: string | null, country?: string | null, lat?: string | number | null, lng?: string | number | null, arriveOn?: string | null, departOn?: string | null, arrivedBy?: string | null, base?: boolean | string | null, note?: string | null })}
  <label>
    {t('admin.trips.fields.name')}
    <input name="name" required value={values.name ?? ''} />
  </label>
  <label>
    {t('admin.trips.fields.country')}
    <input name="country" value={values.country ?? ''} />
  </label>
  <label>
    {t('admin.trips.fields.lat')}
    <input name="lat" type="number" step="any" min="-90" max="90" value={values.lat ?? ''} />
  </label>
  <label>
    {t('admin.trips.fields.lng')}
    <input name="lng" type="number" step="any" min="-180" max="180" value={values.lng ?? ''} />
  </label>
  <label>
    {t('admin.trips.fields.arriveOn')}
    <input name="arriveOn" type="date" value={values.arriveOn ?? ''} />
  </label>
  <label>
    {t('admin.trips.fields.departOn')}
    <input name="departOn" type="date" value={values.departOn ?? ''} />
  </label>
  <label>
    {t('admin.trips.fields.arrivedBy')}
    <select name="arrivedBy">
      <option value="" selected={!values.arrivedBy}>{t('admin.trips.modeNone')}</option>
      {#each MODES as option (option)}
        <option value={option} selected={option === values.arrivedBy}>{t(`look.modes.${option}`)}</option>
      {/each}
    </select>
  </label>
  <label class="check">
    <input type="checkbox" name="base" checked={values.base === true || values.base === 'on'} />
    {t('admin.trips.fields.base')}
  </label>
  <label>
    {t('admin.trips.fields.note')}
    <textarea name="note" rows="2">{values.note ?? ''}</textarea>
  </label>
{/snippet}

{#snippet legFields(values: { segment?: string | null, stopId?: string | number | null, fromName?: string | null, fromLat?: string | number | null, fromLng?: string | number | null, toName?: string | null, toLat?: string | number | null, toLng?: string | number | null, mode?: string | null, date?: string | null, label?: string | null })}
  <label>
    {t('admin.trips.fields.segment')}
    <select name="segment">
      {#each SEGMENT_NAMES as segment (segment)}
        <option value={segment} selected={segment === (values.segment ?? 'out')}>{t(`admin.trips.segments.${segment}`)}</option>
      {/each}
    </select>
  </label>
  {@render stopSelect(values.stopId, t('admin.trips.fields.legStop'))}
  <label>
    {t('admin.trips.fields.fromName')}
    <input name="fromName" required value={values.fromName ?? ''} />
  </label>
  <label>
    {t('admin.trips.fields.lat')}
    <input name="fromLat" type="number" step="any" min="-90" max="90" required value={values.fromLat ?? ''} />
  </label>
  <label>
    {t('admin.trips.fields.lng')}
    <input name="fromLng" type="number" step="any" min="-180" max="180" required value={values.fromLng ?? ''} />
  </label>
  <label>
    {t('admin.trips.fields.toName')}
    <input name="toName" required value={values.toName ?? ''} />
  </label>
  <label>
    {t('admin.trips.fields.lat')}
    <input name="toLat" type="number" step="any" min="-90" max="90" required value={values.toLat ?? ''} />
  </label>
  <label>
    {t('admin.trips.fields.lng')}
    <input name="toLng" type="number" step="any" min="-180" max="180" required value={values.toLng ?? ''} />
  </label>
  <label>
    {t('admin.trips.fields.mode')}
    <select name="mode">
      <option value="" selected={!values.mode}>{t('admin.trips.modeNone')}</option>
      {#each MODES as option (option)}
        <option value={option} selected={option === values.mode}>{t(`look.modes.${option}`)}</option>
      {/each}
    </select>
  </label>
  <label>
    {t('admin.trips.fields.legDate')}
    <input name="date" type="date" value={values.date ?? ''} />
  </label>
  <label>
    {t('admin.trips.fields.legLabel')}
    <input name="label" value={values.label ?? ''} />
  </label>
{/snippet}

{#snippet dayTripFields(values: { title?: string | null, date?: string | null, note?: string | null })}
  <label>
    {t('admin.trips.fields.title')}
    <input name="title" required value={values.title ?? ''} />
  </label>
  <label>
    {t('admin.trips.fields.dayTripDate')}
    <input name="date" type="date" value={values.date ?? ''} />
  </label>
  <label>
    {t('admin.trips.fields.note')}
    <textarea name="note" rows="2">{values.note ?? ''}</textarea>
  </label>
{/snippet}

{#snippet pinFields(values: { name?: string | null, lat?: string | number | null, lng?: string | number | null, note?: string | null }, required: boolean)}
  <label>
    {t('admin.trips.fields.name')}
    <input name="name" required value={values.name ?? ''} />
  </label>
  <label>
    {t('admin.trips.fields.lat')}
    <input name="lat" type="number" step="any" min="-90" max="90" {required} value={values.lat ?? ''} />
  </label>
  <label>
    {t('admin.trips.fields.lng')}
    <input name="lng" type="number" step="any" min="-180" max="180" {required} value={values.lng ?? ''} />
  </label>
  {#if !required}
    <small>{t('admin.pings.coordinatesHint')}</small>
  {/if}
  <label>
    {t('admin.trips.fields.note')}
    <textarea name="note" rows="2">{values.note ?? ''}</textarea>
  </label>
{/snippet}

{#snippet dayTripList(stopId: number)}
  {@const dayTrips = data.dayTrips[stopId] ?? []}
  {@const newScope = `newDayTrip-${stopId}`}
  <div style="margin: 0.75rem 0 0.75rem 1rem; padding-left: 0.75rem; border-left: 2px dotted var(--sepia);">
    <h4 style="margin: 0 0 0.5rem;">{t('admin.trips.dayTrips')}</h4>
    {#if dayTrips.length}
      <ol class="ledger numbered">
        {#each dayTrips as dayTrip, index (dayTrip.id)}
          {@const scope = `daytrip-${dayTrip.id}`}
          {@const pinScope = `newPin-${dayTrip.id}`}
          <li>
            <strong>{dayTrip.title}</strong>{#if dayTrip.date}, <time datetime={dayTrip.date}>{formatDate(dayTrip.date)}</time>{/if}
            {#if dayTrip.note}
              <br />{dayTrip.note}
            {/if}
            {@render status(scope)}
            <form method="POST" action="?/moveDayTrip" class="inline">
              <input type="hidden" name="id" value={dayTrip.id} />
              <button type="submit" name="direction" value="up" disabled={index === 0}>{t('admin.trips.up')}</button>
              <button type="submit" name="direction" value="down" disabled={index === dayTrips.length - 1}>{t('admin.trips.down')}</button>
            </form>
            <form method="POST" action="?/deleteDayTrip" class="inline">
              <input type="hidden" name="id" value={dayTrip.id} />
              <button type="submit">{t('admin.trips.delete')}</button>
            </form>
            <details open={Boolean(failed(scope))}>
              <summary>{t('admin.trips.edit')}</summary>
              <form method="POST" action="?/updateDayTrip" class="form">
                <input type="hidden" name="id" value={dayTrip.id} />
                {@render dayTripFields(failed(scope) ?? dayTrip)}
                <button type="submit">{t('admin.trips.save')}</button>
              </form>
            </details>

            <h5 style="margin: 0.5rem 0 0.25rem;">{t('admin.trips.pins')}</h5>
            {#if dayTrip.pins.length}
              <ol class="plain-list" style="display: grid; gap: 0.5rem;">
                {#each dayTrip.pins as pin, pinIndex (pin.id)}
                  {@const scope = `pin-${pin.id}`}
                  <li>
                    <span class="pin-number small" aria-hidden="true">{pin.label}</span>
                    <strong>{pin.name}</strong> ({pin.lat}, {pin.lng})
                    {#if pin.note}
                      <br />{pin.note}
                    {/if}
                    {@render status(scope)}
                    <form method="POST" action="?/movePin" class="inline">
                      <input type="hidden" name="id" value={pin.id} />
                      <button type="submit" name="direction" value="up" disabled={pinIndex === 0}>{t('admin.trips.up')}</button>
                      <button type="submit" name="direction" value="down" disabled={pinIndex === dayTrip.pins.length - 1}>{t('admin.trips.down')}</button>
                    </form>
                    <form method="POST" action="?/deletePin" class="inline">
                      <input type="hidden" name="id" value={pin.id} />
                      <button type="submit">{t('admin.trips.delete')}</button>
                    </form>
                    <details open={Boolean(failed(scope))}>
                      <summary>{t('admin.trips.edit')}</summary>
                      <form method="POST" action="?/updatePin" class="form">
                        <input type="hidden" name="id" value={pin.id} />
                        {@render pinFields(failed(scope) ?? pin, true)}
                        <button type="submit">{t('admin.trips.save')}</button>
                      </form>
                    </details>
                  </li>
                {/each}
              </ol>
            {/if}
            <details open={form?.scope === pinScope}>
              <summary>{t('admin.trips.addPin')}</summary>
              <form method="POST" action="?/addPin" class="form">
                <input type="hidden" name="dayTripId" value={dayTrip.id} />
                {@render pinFields(failed(pinScope) ?? {}, false)}
                {@render status(pinScope)}
                <button type="submit">{t('admin.trips.addPin')}</button>
              </form>
            </details>
          </li>
        {/each}
      </ol>
    {/if}
    <details open={form?.scope === newScope}>
      <summary>{t('admin.trips.addDayTrip')}</summary>
      <form method="POST" action="?/addDayTrip" class="form">
        <input type="hidden" name="stopId" value={stopId} />
        {@render dayTripFields(failed(newScope) ?? {})}
        {@render status(newScope)}
        <button type="submit">{t('admin.trips.addDayTrip')}</button>
      </form>
    </details>
  </div>
{/snippet}

{#snippet stopSelect(selected: string | number | null | undefined, label: string)}
  <label>
    {label}
    <select name="stopId">
      <option value="" selected={!selected}>{t('admin.trips.noStop')}</option>
      {#each data.stops as stop (stop.id)}
        <option value={stop.id} selected={String(stop.id) === String(selected ?? '')}>{stop.name}</option>
      {/each}
    </select>
  </label>
{/snippet}

{#snippet photoVisibility(selected: string | null | undefined, label: string)}
  <label>
    {label}
    <select name="visibility">
      <option value="" selected={!selected}>{t('admin.trips.photoVisibility.all')}</option>
      {#each photoVisibilities as visibility (visibility)}
        <option value={visibility} selected={visibility === selected}>{t(`admin.trips.photoVisibility.${visibility}`)}</option>
      {/each}
    </select>
  </label>
{/snippet}

{#snippet photoFields(values: { caption?: string | null, stopId?: string | number | null, entryId?: string | number | null, visibility?: string | null })}
  <label>
    {t('admin.trips.fields.caption')}
    <input name="caption" value={values.caption ?? ''} />
  </label>
  {@render stopSelect(values.stopId, t('admin.trips.fields.stop'))}
  <label>
    {t('admin.trips.fields.photoEntry')}
    <select name="entryId">
      <option value="" selected={!values.entryId}>{t('admin.trips.noEntry')}</option>
      {#each data.entries as entry (entry.id)}
        <option value={entry.id} selected={String(entry.id) === String(values.entryId ?? '')}>{formatDate(entry.date)}{entry.title
          ? `: ${entry.title}`
          : ''}</option>
      {/each}
    </select>
  </label>
  {@render photoVisibility(values.visibility, t('admin.trips.fields.photoVisibility'))}
{/snippet}

{#snippet entryFields(values: { date?: string | null, title?: string | null, stopId?: string | number | null, body?: string | null })}
  <label>
    {t('admin.trips.fields.date')}
    <input name="date" type="date" required value={values.date ?? ''} />
  </label>
  <label>
    {t('admin.trips.fields.entryTitle')}
    <input name="title" value={values.title ?? ''} />
  </label>
  {@render stopSelect(values.stopId, t('admin.trips.fields.stop'))}
  <label>
    {t('admin.trips.fields.body')}
    <textarea name="body" rows="6" required>{values.body ?? ''}</textarea>
  </label>
{/snippet}

<main class="page">
  <p><a href={resolve('/admin/trips')}>{t('admin.trips.back')}</a></p>
  <h1>{data.trip.title}</h1>
  <p>
    <Stamp size="small" tone={data.trip.visibility === 'public'
      ? 'ink'
      : 'stamp'} tilt={-2}>{t(`admin.trips.visibility.${data.trip.visibility}`)}</Stamp>
    <a href={resolve('/trips/[slug]', { slug: data.trip.slug })}>{t('admin.trips.viewPublic')}</a>
  </p>

  <section>
    <h2>{t('admin.trips.trip')}</h2>
    <form method="POST" action="?/saveTrip" class="form">
      <label>
        {t('admin.trips.fields.title')}
        <input name="title" required value={failed('trip')?.title ?? data.trip.title} />
      </label>
      <label>
        {t('admin.trips.fields.slug')}
        <input name="slug" required value={failed('trip')?.slug ?? data.trip.slug} />
      </label>
      <label>
        {t('admin.trips.fields.summary')}
        <textarea name="summary" rows="3">{failed('trip')?.summary ?? data.trip.summary ?? ''}</textarea>
      </label>
      <label>
        {t('admin.trips.fields.startDate')}
        <input name="startDate" type="date" required value={failed('trip')?.startDate ?? data.trip.startDate} />
      </label>
      <label>
        {t('admin.trips.fields.endDate')}
        <input name="endDate" type="date" value={failed('trip')?.endDate ?? data.trip.endDate ?? ''} />
      </label>
      <label>
        {t('admin.trips.fields.visibility')}
        <select name="visibility">
          {#each visibilities as visibility (visibility)}
            <option value={visibility} selected={visibility === (failed('trip')?.visibility ?? data.trip.visibility)}>{t(`admin.trips.visibility.${visibility}`)}</option>
          {/each}
        </select>
      </label>
      <fieldset class="look">
        <legend>{t('admin.trips.fields.ink')}</legend>
        <label class="swatch">
          <input type="radio" name="ink" value="" bind:group={ink} />
          <span class="auto">{t('look.auto')}</span>
        </label>
        {#each INK_NAMES as name (name)}
          <label class="swatch" title={t(`look.inks.${name}`)}>
            <input type="radio" name="ink" value={name} bind:group={ink} />
            <span class="dot" style:--ink="var(--trip-{name})"></span>
            <span class="visually-hidden">{t(`look.inks.${name}`)}</span>
          </label>
        {/each}
      </fieldset>
      <fieldset class="look">
        <legend>{t('admin.trips.fields.stamp')}</legend>
        <label class="swatch">
          <input type="radio" name="stamp" value="" bind:group={stamp} />
          <span class="auto">{t('look.auto')}</span>
        </label>
        {#each STAMP_SHAPES as shape (shape)}
          <label class="swatch">
            <input type="radio" name="stamp" value={shape} bind:group={stamp} />
            <span class="auto">{t(`look.stamps.${shape}`)}</span>
          </label>
        {/each}
      </fieldset>
      <fieldset class="look">
        <legend>{t('admin.trips.fields.mode')}</legend>
        <label class="swatch">
          <input type="radio" name="mode" value="" bind:group={mode} />
          <span class="auto">{t('admin.trips.modeNone')}</span>
        </label>
        {#each MODES as option (option)}
          <label class="swatch">
            <input type="radio" name="mode" value={option} bind:group={mode} />
            <span class="auto">{t(`look.modes.${option}`)}</span>
          </label>
        {/each}
      </fieldset>
      <div class="proof">
        <TripStamp title={data.trip.title} startDate={data.trip.startDate} endDate={data.trip.endDate} shape={look.stamp} color={look.color} mode={isMode(mode)
          ? mode
          : null} tilt={-3} />
      </div>
      {@render status('trip')}
      <button type="submit">{t('admin.trips.save')}</button>
    </form>
    <form method="POST" action="?/deleteTrip" onsubmit={confirmDelete} style="margin-top: 0.75rem;">
      <button type="submit">{t('admin.trips.delete')}</button>
    </form>
  </section>

  <section>
    <h2>{t('admin.trips.stops')}</h2>
    {#if data.stops.length}
      <ol class="ledger numbered">
        {#each data.stops as stop, index (stop.id)}
          {@const scope = `stop-${stop.id}`}
          <li>
            <strong>{stop.name}</strong>{#if stop.country}, {stop.country}{/if}
            {#if stop.lat !== null && stop.lng !== null}
              ({stop.lat}, {stop.lng})
            {/if}
            {#if stop.arriveOn || stop.departOn}
              <br />{formatDateRange(stop.arriveOn, stop.departOn)}
            {/if}
            {#if stop.note}
              <br />{stop.note}
            {/if}
            {@render status(scope)}
            <form method="POST" action="?/moveStop" class="inline">
              <input type="hidden" name="id" value={stop.id} />
              <button type="submit" name="direction" value="up" disabled={index === 0}>{t('admin.trips.up')}</button>
              <button type="submit" name="direction" value="down" disabled={index === data.stops.length - 1}>{t('admin.trips.down')}</button>
            </form>
            <form method="POST" action="?/deleteStop" class="inline">
              <input type="hidden" name="id" value={stop.id} />
              <button type="submit">{t('admin.trips.delete')}</button>
            </form>
            <details open={Boolean(failed(scope))}>
              <summary>{t('admin.trips.edit')}</summary>
              <form method="POST" action="?/updateStop" class="form">
                <input type="hidden" name="id" value={stop.id} />
                {@render stopFields(failed(scope) ?? stop)}
                <button type="submit">{t('admin.trips.save')}</button>
              </form>
            </details>
            {@render dayTripList(stop.id)}
          </li>
        {/each}
      </ol>
    {:else}
      <p>{t('admin.trips.noStops')}</p>
    {/if}

    <h3>{t('admin.trips.addStop')}</h3>
    <form method="POST" action="?/addStop" class="form">
      {@render stopFields(failed('newStop') ?? {})}
      {@render status('newStop')}
      <button type="submit">{t('admin.trips.addStop')}</button>
    </form>
  </section>

  <section>
    <h2>{t('admin.trips.legs')}</h2>
    <p>{t('admin.trips.legsIntro')}</p>
    {#if data.legs.length}
      <ol class="plain-list">
        {#each data.legs as leg (leg.id)}
          {@const scope = `leg-${leg.id}`}
          {@const into = data.stops.find(stop => stop.id === leg.stopId)?.name ?? ''}
          <li>
            <em>{t(`admin.trips.segments.${leg.segment}`)}{#if leg.segment === 'arrive'} {into}{/if}</em>:
            {t('admin.trips.legRoute', { from: leg.fromName, to: leg.toName })}
            {#if leg.mode}({t(`look.modes.${leg.mode}`)}){/if}
            {#if leg.label}{leg.label}{/if}
            {#if leg.date}<br />{formatDate(leg.date)}{/if}
            {@render status(scope)}
            <form method="POST" action="?/moveLeg" class="inline">
              <input type="hidden" name="id" value={leg.id} />
              <button type="submit" name="direction" value="up">{t('admin.trips.up')}</button>
              <button type="submit" name="direction" value="down">{t('admin.trips.down')}</button>
            </form>
            <form method="POST" action="?/deleteLeg" class="inline">
              <input type="hidden" name="id" value={leg.id} />
              <button type="submit">{t('admin.trips.delete')}</button>
            </form>
            <details open={Boolean(failed(scope))}>
              <summary>{t('admin.trips.edit')}</summary>
              <form method="POST" action="?/updateLeg" class="form">
                <input type="hidden" name="id" value={leg.id} />
                {@render legFields(failed(scope) ?? leg)}
                <button type="submit">{t('admin.trips.save')}</button>
              </form>
            </details>
          </li>
        {/each}
      </ol>
    {:else}
      <p>{t('admin.trips.noLegs')}</p>
    {/if}

    <h3>{t('admin.trips.addLeg')}</h3>
    <form method="POST" action="?/addLeg" class="form">
      {@render legFields(failed('newLeg') ?? {})}
      {@render status('newLeg')}
      <button type="submit">{t('admin.trips.addLeg')}</button>
    </form>
  </section>

  <section>
    <h2>{t('admin.trips.journal')}</h2>
    {#if data.entries.length}
      <ul class="ledger">
        {#each data.entries as entry (entry.id)}
          {@const scope = `entry-${entry.id}`}
          <li>
            <strong><time datetime={entry.date}>{formatDate(entry.date)}</time>{#if entry.title}, {entry.title}{/if}</strong>
            {#if entry.stopId}
              ({stopName(entry.stopId)})
            {/if}
            <p style="white-space: pre-wrap;">{entry.body}</p>
            {@render status(scope)}
            <form method="POST" action="?/deleteEntry" class="inline">
              <input type="hidden" name="id" value={entry.id} />
              <button type="submit">{t('admin.trips.delete')}</button>
            </form>
            <details open={Boolean(failed(scope))}>
              <summary>{t('admin.trips.edit')}</summary>
              <form method="POST" action="?/updateEntry" class="form">
                <input type="hidden" name="id" value={entry.id} />
                {@render entryFields(failed(scope) ?? entry)}
                <button type="submit">{t('admin.trips.save')}</button>
              </form>
            </details>
          </li>
        {/each}
      </ul>
    {:else}
      <p>{t('admin.trips.noEntries')}</p>
    {/if}

    <h3>{t('admin.trips.addEntry')}</h3>
    <form method="POST" action="?/addEntry" class="form">
      {@render entryFields(failed('newEntry') ?? {})}
      {@render status('newEntry')}
      <button type="submit">{t('admin.trips.addEntry')}</button>
    </form>
  </section>

  <section>
    <h2>{t('admin.trips.photos')}</h2>
    {#if data.photos.length}
      <ol style="display: grid; grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr)); gap: 1rem; list-style: none; padding: 0;">
        {#each data.photos as photo, index (photo.id)}
          {@const scope = `photo-${photo.id}`}
          {@const size = thumbSize(photo)}
          <li>
            <img src={photoUrl(photo.id, 'thumb')} alt={photo.caption ?? ''} loading="lazy" width={size.width} height={size.height} style="max-width: 100%; height: auto;" />
            {#if photo.caption}
              <p>{photo.caption}</p>
            {/if}
            {#if photo.stopName}
              <p>({photo.stopName})</p>
            {/if}
            {#if photo.visibility}
              <p class="held">{t(`admin.trips.photoVisibility.${photo.visibility}`)}</p>
            {/if}
            {@render status(scope)}
            <form method="POST" action="?/movePhoto" class="inline">
              <input type="hidden" name="id" value={photo.id} />
              <button type="submit" name="direction" value="up" disabled={index === 0}>{t('admin.trips.up')}</button>
              <button type="submit" name="direction" value="down" disabled={index === data.photos.length - 1}>{t('admin.trips.down')}</button>
            </form>
            <form method="POST" action="?/deletePhoto" class="inline">
              <input type="hidden" name="id" value={photo.id} />
              <button type="submit">{t('admin.trips.delete')}</button>
            </form>
            <details open={Boolean(failed(scope))}>
              <summary>{t('admin.trips.edit')}</summary>
              <form method="POST" action="?/updatePhoto" class="form">
                <input type="hidden" name="id" value={photo.id} />
                {@render photoFields(failed(scope) ?? photo)}
                <button type="submit">{t('admin.trips.save')}</button>
              </form>
            </details>
          </li>
        {/each}
      </ol>
    {:else}
      <p>{t('admin.trips.noPhotos')}</p>
    {/if}

    <h3>{t('admin.trips.addPhotos')}</h3>
    <form method="POST" action="?/addPhotos" enctype="multipart/form-data" class="form">
      <label>
        {t('admin.trips.fields.photos')}
        <input type="file" name="photos" accept="image/jpeg,image/png,image/webp" multiple required />
        <small>{t('admin.trips.photosHint')}</small>
      </label>
      {@render stopSelect(null, t('admin.trips.fields.photoStop'))}
      {@render photoVisibility(null, t('admin.trips.fields.photosVisibility'))}
      {@render status('newPhotos')}
      <button type="submit">{t('admin.trips.addPhotos')}</button>
    </form>
  </section>
</main>

<style lang="scss">
  // Marks a photo that not everyone who sees the trip gets to see
  .held {
    margin: 0;
    color: var(--stamp);
    font-family: var(--font-type);
    font-size: 0.8rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .look {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    margin: 0;
    padding: 0;
    border: 0;

    legend {
      margin-bottom: 0.25rem;
      padding: 0;
      color: var(--ink-soft);
      font-family: var(--font-type);
      font-size: 0.95rem;
    }
  }

  // The radio itself is hidden and the chip next to it shows the choice, ringed in gold when it's the one
  .swatch {
    display: inline-flex;
    cursor: pointer;

    input {
      position: absolute;
      opacity: 0;
    }

    .auto {
      padding: 0.25rem 0.6rem;
      border: 1.5px dashed var(--line);
      border-radius: var(--radius);
      font-size: 0.85rem;
    }

    .dot {
      width: 1.7rem;
      height: 1.7rem;
      border: 2px solid var(--paper-light);
      border-radius: 50%;
      background: var(--ink);
      box-shadow: 0 0 0 1.5px var(--line);
    }

    input:checked + .auto {
      border-style: solid;
      border-color: var(--ink);
      background: var(--paper-light);
    }

    input:checked + .dot {
      box-shadow: 0 0 0 2.5px var(--gold);
    }

    input:focus-visible + span {
      outline: 3px solid var(--gold);
      outline-offset: 2px;
    }
  }

  .proof {
    display: grid;
    place-items: center;
    min-height: 11rem;
    padding: 1rem;
    border: 1.5px dashed var(--line);
    border-radius: var(--radius);
    background: var(--paper-light);
  }
</style>
