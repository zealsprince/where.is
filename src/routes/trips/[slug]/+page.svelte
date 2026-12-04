<script lang="ts">
  import type { SubmitFunction } from '$app/forms'
  import type { Attachment } from 'svelte/attachments'
  import type { Marker, Pin } from '#lib/map/bounds.ts'
  import type { PinTarget } from '#lib/map/pins.ts'
  import type { PageProps } from './$types'
  import { deserialize, enhance } from '$app/forms'
  import { invalidateAll } from '$app/navigation'
  import { resolve } from '$app/paths'
  import Flag from '#lib/components/Flag.svelte'
  import LinkPreview from '#lib/components/LinkPreview.svelte'
  import PhotoViewer from '#lib/components/PhotoViewer.svelte'
  import ModeGlyph from '#lib/components/postal/ModeGlyph.svelte'
  import Postcard from '#lib/components/Postcard.svelte'
  import Prints from '#lib/components/Prints.svelte'
  import PushPin from '#lib/components/PushPin.svelte'
  import Stamp from '#lib/components/Stamp.svelte'
  import TripMap from '#lib/components/TripMap.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { placeEntries } from '#lib/itinerary.ts'
  import { dateMark, MODES, tripLook } from '#lib/look.ts'
  import { dayTripRoutes, stopNumbers } from '#lib/map/bounds.ts'
  import { tiltFor } from '#lib/map/pins.ts'
  import { strung } from '#lib/map/strung.ts'
  import { buildThreads, exactStretch } from '#lib/map/threads.ts'
  import { photosByEntry, photoUrl, thumbSize } from '#lib/photos.ts'
  import { stationsOf } from '#lib/stations.ts'

  const { data, form }: PageProps = $props()
  const { t, formatDate, formatDateRange, formatRelative } = useI18n()

  // Editing in place, mine alone: the header, or one stop or entry at a time
  let editingTrip = $state(false)
  let editingStop = $state<number | null>(null)
  let addingStop = $state(false)
  let editingEntry = $state<number | null>(null)
  // A new entry starts at the stop I asked from, or at none when I asked from the foot of the list
  let addingEntry = $state<{ stopId: number | null } | null>(null)
  // The legs of one stretch at a time: the way out, the way into a stop, or the way home
  let openStretch = $state<string | null>(null)
  let editingLeg = $state<number | null>(null)
  let addingLeg = $state<string | null>(null)
  // Stations are looked up a second apart, so a long list keeps the form waiting a while
  let lookingUp = $state(false)
  // The one leg I'm dragging about on the map, and how its last drop went
  let onMap = $state<number | null>(null)
  let rerouting = $state(false)
  let rerouteError = $state<string | null>(null)

  const mapLeg = $derived(data.legRows.find(leg => leg.id === onMap) ?? null)
  const mapEdit = $derived(mapLeg && {
    id: mapLeg.id,
    from: [mapLeg.fromLng, mapLeg.fromLat] as [number, number],
    to: [mapLeg.toLng, mapLeg.toLat] as [number, number],
    via: mapLeg.via ?? [],
    path: mapLeg.path,
  })

  // Every drop on the map saves at once and comes back routed along the roads again
  async function reroute(route: { from: [number, number], to: [number, number], via: [number, number][] }) {
    if (onMap === null)
      return

    const body = new FormData()
    body.set('id', String(onMap))
    body.set('route', JSON.stringify(route))
    rerouting = true
    try {
      const response = await fetch('?/dragLeg', {
        method: 'POST',
        body,
        headers: { 'x-sveltekit-action': 'true' },
      })
      const result = deserialize(await response.text())
      rerouteError = result.type === 'failure'
        ? String(result.data?.error ?? '')
        : result.type === 'error'
          ? String(result.error?.message ?? result.error ?? '')
          : null
    }
    catch {
      rerouteError = t('trip.rerouteFailed')
    }
    await invalidateAll()
    rerouting = false
  }

  // A save that went through closes its form, one that didn't keeps it open with the error under it
  const closeOnSave = (close: () => void): SubmitFunction => () => async ({ result, update }) => {
    await update({ reset: false })
    if (result.type === 'success')
      close()
  }

  const guardDelete = (question: string) => (event: MouseEvent) => {
    // eslint-disable-next-line no-alert -- a native prompt is enough to guard one delete
    if (!confirm(question))
      event.preventDefault()
  }

  const failed = (scope: string) => form?.scope === scope && 'error' in form
    ? form
    : null

  // Saving the stations replaces the legs of the stretch, so whatever leg form was open is stale
  const saveStations: SubmitFunction = () => {
    lookingUp = true
    return async ({ result, update }) => {
      await update({ reset: false })
      lookingUp = false
      if (result.type === 'success') {
        editingLeg = null
        addingLeg = null
      }
    }
  }

  // Editing a place's name clears its coordinates, so the old ones don't stay behind under a new name
  const renamed = (end: 'from' | 'to') => (event: Event & { currentTarget: HTMLInputElement }) => {
    for (const axis of ['Lat', 'Lng']) {
      const input = event.currentTarget.form?.elements.namedItem(`${end}${axis}`)
      if (input instanceof HTMLInputElement)
        input.value = ''
    }
  }

  // A save that went through without finding the place on the map, so I know to add the coordinates by hand
  const unplaced = (scope: string) => form?.scope === scope && 'geocodeFailed' in form && form.geocodeFailed

  const look = $derived(tripLook(data.trip))
  // A base has no number, so the stops count up past it
  const numbers = $derived(stopNumbers(data.stops))

  const pins = $derived(data.stops.flatMap(({ id, name, lat, lng, position, arrivedBy, base }): Pin[] =>
    lat !== null && lng !== null
      ? [
          {
            id,
            // Ties the pins to the trip, which is how its legs and its way from home find them
            tripId: data.trip.id,
            name,
            lat,
            lng,
            position,
            color: look.color,
            mode: arrivedBy ?? data.trip.mode ?? undefined,
            base,
            number: numbers.get(id),
          },
        ]
      : []))

  // The stop a pin pointed at, lit up in the itinerary
  let lit = $state<number>()
  // Where a stop picked in the list sends the map
  let spot = $state<{ lat: number, lng: number } | null>(null)
  let mapWrap = $state<HTMLDivElement>()
  let tall = $state(false)

  function showOnMap(id: number) {
    onMap = id
    rerouteError = null
    mapWrap?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  // A stop's pin and its day trip pins lead to that stop in the list, the check-in star to the check-ins
  function jump({ kind, id }: PinTarget) {
    lit = kind === 'now'
      ? undefined
      : id

    document.getElementById(kind === 'now'
      ? 'check-ins'
      : `stop-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  // The other way round: a stop picked in the list lights up and the map goes to it
  function locate(stop: { id: number, lat: number | null, lng: number | null }) {
    if (stop.lat === null || stop.lng === null)
      return

    lit = stop.id
    // A new object every time, so picking the same stop again still moves the map back to it
    spot = { lat: stop.lat, lng: stop.lng }

    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    mapWrap?.scrollIntoView({
      behavior: reduced
        ? 'auto'
        : 'smooth',
      block: 'nearest',
    })
  }

  // The pins in the list answer a click like the map's do and stay out of the tab order, since the stop's name is the button
  function pressed(action: () => void): Attachment<HTMLElement> {
    return (node) => {
      node.addEventListener('click', action)
      return () => node.removeEventListener('click', action)
    }
  }

  const routes = $derived(dayTripRoutes(data.dayTrips))

  // ── Gallery ──

  // Two full rows to start with. How many fit across is read off the grid itself, since that depends on the window
  const ROWS = 2
  let columns = $state(6)
  let allPhotos = $state(false)
  const shownPhotos = $derived(allPhotos
    ? data.photos
    : data.photos.slice(0, columns * ROWS))

  const countColumns: Attachment<HTMLElement> = (grid) => {
    const observer = new ResizeObserver(() => {
      columns = getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length || 1
    })
    observer.observe(grid)
    return () => observer.disconnect()
  }

  // The same choices as the admin's, an empty one leaving the photo to the trip's visibility
  const photoVisibilities = ['guests', 'private'] as const

  const placed = $derived(placeEntries(data.entries, data.stops))

  // The stations between two stops have no place in the list, so a way in that went over the ground all along is
  // the one straight line between their pins
  const exactInto = $derived(new Set(data.stops.flatMap((stop, index) => {
    const chain = data.legs.filter(leg => leg.segment === 'arrive' && leg.stopId === stop.id)
    return exactStretch(chain, stop.arrivedBy ?? data.trip.mode ?? undefined)
      ? [index]
      : []
  })))

  // The map's threads, hung from pin to pin down the list. Each end's lat is the stop's place in it, which is how
  // strung finds its pin
  const strings = $derived(buildThreads(data.stops.map((stop, index): Pin => ({
    id: stop.id,
    tripId: data.trip.id,
    name: stop.name,
    lat: index,
    lng: 0,
    position: index,
    color: look.color,
    mode: stop.arrivedBy ?? data.trip.mode ?? undefined,
    base: stop.base,
  })), []).map(thread => exactInto.has(thread.to.lat)
    ? { ...thread, exact: true }
    : thread))

  type Segment = 'out' | 'arrive' | 'back'

  interface End {
    name: string
    lat: number | null
    lng: number | null
  }

  // A stretch of legs and what a new leg in it starts from and heads for. The way out starts at home, which the page
  // has no name for
  interface Stretch {
    key: string
    segment: Segment
    stopId: number | null
    start: End | null
    end: End | null
    mode: string | null
  }

  const endOf = ({ name, lat, lng }: End): End => ({ name, lat, lng })

  // The first stop's way in is the way out from home, every other stop's is its own
  const stretchInto = (index: number): Stretch => {
    const stop = data.stops[index]
    return index === 0
      ? {
          key: 'out',
          segment: 'out',
          stopId: null,
          start: null,
          end: endOf(stop),
          mode: data.trip.mode,
        }
      : {
          key: `arrive-${stop.id}`,
          segment: 'arrive',
          stopId: stop.id,
          start: endOf(data.stops[index - 1]),
          end: endOf(stop),
          mode: stop.arrivedBy ?? data.trip.mode,
        }
  }

  const wayHome = $derived<Stretch | null>(data.stops.length
    ? {
        key: 'back',
        segment: 'back',
        stopId: null,
        start: endOf(data.stops.at(-1)!),
        end: null,
        mode: data.trip.mode,
      }
    : null)

  const chainOf = ({ segment, stopId }: Stretch) => data.legRows.filter(leg => leg.segment === segment && leg.stopId === stopId)

  // A new leg carries on from the last one, or spans the whole stretch when it's the first
  function freshLeg(stretch: Stretch) {
    const last = chainOf(stretch).at(-1)
    const from = last
      ? { name: last.toName, lat: last.toLat, lng: last.toLng }
      : stretch.start
    const to = last
      ? null
      : stretch.end

    return {
      fromName: from?.name,
      fromLat: from?.lat,
      fromLng: from?.lng,
      toName: to?.name,
      toLat: to?.lat,
      toLng: to?.lng,
      mode: stretch.mode,
    }
  }

  function toggleStretch(key: string) {
    openStretch = openStretch === key
      ? null
      : key
    editingLeg = null
    addingLeg = null
  }

  let viewing: number | null = $state(null)

  // Each entry's photos, in the trip's order, with where they sit in the viewer's list
  const byEntry = $derived(photosByEntry(data.photos))
  const photosOf = (entryId: number) => byEntry.get(entryId) ?? []

  // Without scripts the thumbnail is a plain link to the large file. A click with a modifier is someone asking for a new tab, so that stays a link too
  function view(event: MouseEvent, index: number) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return

    event.preventDefault()
    viewing = index
  }

  // What a pasted link shows: my summary, or failing that the dates and the route
  const blurb = $derived(data.trip.summary ?? [
    formatDateRange(data.trip.startDate, data.trip.endDate),
    data.stops.map(stop => stop.name).join(', '),
  ].filter(Boolean).join('. '))

  const cover = $derived(data.photos.length
    ? {
        path: photoUrl(data.photos[0].id, 'large'),
        width: data.photos[0].width,
        height: data.photos[0].height,
        alt: data.photos[0].caption,
      }
    : undefined)

  const markers = $derived(data.checkIns.flatMap(({ place, lat, lng }): Marker[] =>
    place !== null && lat !== null && lng !== null
      ? [
          { lat, lng, label: place },
        ]
      : []))
</script>

<svelte:head>
  <title>{data.trip.title}</title>
</svelte:head>

<LinkPreview title={data.trip.title} description={blurb} image={cover} />

<main class="page wide">
  <p class="back"><a class="return" href={resolve('/')}>{t('trip.allTrips')}</a></p>

  <Postcard tag="header" tilt={false} class="trip-header">
    {#if editingTrip}
      <form method="POST" action="?/saveTrip" class="edit" use:enhance={closeOnSave(() => editingTrip = false)}>
        <label>
          {t('admin.trips.fields.title')}
          <input name="title" required value={data.trip.title} />
        </label>
        <label>
          {t('admin.trips.fields.summary')}
          <textarea name="summary" rows="2">{data.trip.summary ?? ''}</textarea>
        </label>
        <div class="row">
          <label>
            {t('admin.trips.fields.startDate')}
            <input name="startDate" type="date" required value={data.trip.startDate} />
          </label>
          <label>
            {t('admin.trips.fields.endDate')}
            <input name="endDate" type="date" value={data.trip.endDate ?? ''} />
          </label>
          <label>
            {t('admin.trips.fields.mode')}
            <select name="mode">
              <option value="" selected={!data.trip.mode}>{t('admin.trips.modeNone')}</option>
              {#each MODES as option (option)}
                <option value={option} selected={option === data.trip.mode}>{t(`look.modes.${option}`)}</option>
              {/each}
            </select>
          </label>
        </div>
        {#if failed('trip')}
          <p class="error">{failed('trip')?.error}</p>
        {/if}
        <div class="actions">
          <button type="submit">{t('trip.save')}</button>
          <button type="button" onclick={() => editingTrip = false}>{t('trip.cancel')}</button>
        </div>
      </form>
    {:else}
      <h1>{data.trip.title}</h1>
      {#if data.trip.summary}
        <p class="summary">{data.trip.summary}</p>
      {/if}
      {#if data.owner}
        <button type="button" class="edit-toggle" onclick={() => editingTrip = true}>{t('trip.edit')}</button>
      {/if}
    {/if}
    {#snippet address()}
      <Stamp color={look.color} tilt={3} postmark={look.postmark} edge={look.edge}>
        <time datetime={data.trip.startDate}>{formatDateRange(data.trip.startDate, data.trip.endDate)}</time>
      </Stamp>
      {#if data.phase !== 'past'}
        <Stamp tone="sepia" tilt={-2}>{t(`home.phases.${data.phase}`)}</Stamp>
      {/if}
      {#if data.trip.visibility !== 'public'}
        <Stamp tilt={-5}>{t(`admin.trips.visibility.${data.trip.visibility}`)}</Stamp>
      {/if}
    {/snippet}
  </Postcard>

  {#if data.follow === 'none'}
    <form method="POST" action="?/follow" class="follow">
      <button type="submit">{t('follow.follow')}</button>
    </form>
  {:else if data.follow === 'following'}
    <form method="POST" action="?/unfollow" class="follow">
      <button type="submit">{t('follow.following')}</button>
    </form>
  {:else if data.follow === 'everything'}
    <p class="follow"><a href={resolve('/me')}>{t('follow.everything')}</a></p>
  {:else if data.follow === 'anonymous'}
    <p class="follow"><a href={resolve('/login')}>{t('follow.signIn')}</a></p>
  {/if}

  {#if pins.length || markers.length || routes.length}
    <!-- Out of the page's measure to nearly the window's width, and as tall as I ask for -->
    <div class="map-wrap" class:tall bind:this={mapWrap}>
      <TripMap class="trip-map" stops={pins} {markers} dayTrips={routes} legs={data.legs} homes={data.home
        ? [data.home]
        : []} homeFor={data.trip.id} {spot} onselect={jump} editing={mapEdit} onroute={reroute} />
      {#if mapLeg}
        <div class="route-bar" role="status">
          <p class="route-leg">{t('trip.legRoute', { from: mapLeg.fromName, to: mapLeg.toName })}</p>
          <p class="hint">
            {#if rerouting}
              {t('trip.routing')}
            {:else if rerouteError}
              <span class="error">{rerouteError}</span>
            {:else}
              {mapLeg.path
                ? t('trip.routeHint')
                : t('trip.routeHintEnds')}
            {/if}
          </p>
          <div class="actions">
            <button type="button" disabled={rerouting || !mapLeg.via?.length} onclick={() => mapEdit && reroute({ from: mapEdit.from, to: mapEdit.to, via: [] })}>{t('trip.straighten')}</button>
            <button type="button" onclick={() => onMap = null}>{t('trip.doneOnMap')}</button>
          </div>
        </div>
      {/if}
      <button type="button" class="map-toggle" onclick={() => tall = !tall}>
        {tall
          ? t('trip.mapShorter')
          : t('trip.mapTaller')}
      </button>
    </div>
  {/if}

  {#snippet stopFields(values: { name?: string | null, country?: string | null, lat?: string | number | null, lng?: string | number | null, arriveOn?: string | null, departOn?: string | null, arrivedBy?: string | null, base?: boolean | null, note?: string | null })}
    <div class="row">
      <label class="grow">
        {t('admin.trips.fields.name')}
        <input name="name" required value={values.name ?? ''} />
      </label>
      <label class="grow">
        {t('admin.trips.fields.country')}
        <input name="country" value={values.country ?? ''} />
      </label>
    </div>
    <div class="row">
      <label>
        {t('admin.trips.fields.arriveOn')}
        <input name="arriveOn" type="date" value={values.arriveOn ?? ''} />
      </label>
      <label>
        {t('admin.trips.fields.departOn')}
        <input name="departOn" type="date" value={values.departOn ?? ''} />
      </label>
      <label class="grow">
        {t('admin.trips.fields.arrivedBy')}
        <select name="arrivedBy">
          <option value="" selected={!values.arrivedBy}>{t('admin.trips.modeNone')}</option>
          {#each MODES as option (option)}
            <option value={option} selected={option === values.arrivedBy}>{t(`look.modes.${option}`)}</option>
          {/each}
        </select>
      </label>
    </div>
    <label class="check">
      <input type="checkbox" name="base" checked={values.base === true} />
      {t('admin.trips.fields.base')}
    </label>
    <label>
      {t('admin.trips.fields.note')}
      <textarea name="note" rows="2">{values.note ?? ''}</textarea>
    </label>
    <div class="row">
      <label>
        {t('admin.trips.fields.lat')}
        <input name="lat" type="number" step="any" min="-90" max="90" value={values.lat ?? ''} />
      </label>
      <label>
        {t('admin.trips.fields.lng')}
        <input name="lng" type="number" step="any" min="-180" max="180" value={values.lng ?? ''} />
      </label>
    </div>
    <p class="hint">{t('trip.coordinatesHint')}</p>
  {/snippet}

  {#snippet entryForm(values: { id?: number, date?: string | null, title?: string | null, stopId?: number | null, body?: string | null })}
    <div class="row">
      <label>
        {t('admin.trips.fields.date')}
        <input name="date" type="date" required value={values.date ?? data.trip.startDate} />
      </label>
      <label class="grow">
        {t('admin.trips.fields.stop')}
        <select name="stopId">
          <option value="" selected={values.stopId == null}>{t('trip.byDate')}</option>
          {#each data.stops as stop (stop.id)}
            <option value={stop.id} selected={stop.id === values.stopId}>{stop.name}</option>
          {/each}
        </select>
      </label>
    </div>
    <label>
      {t('admin.trips.fields.entryTitle')}
      <input name="title" value={values.title ?? ''} />
    </label>
    <label>
      {t('admin.trips.fields.body')}
      <textarea name="body" rows="6" required>{values.body ?? ''}</textarea>
    </label>
    {#if data.photos.length}
      <!-- A photo already with another entry is dimmed, ticking it here moves it over -->
      <fieldset class="picker">
        <legend>{t('trip.entryPhotos')}</legend>
        <input type="hidden" name="photos" value="on" />
        {#each data.photos as photo (photo.id)}
          <label class:taken={photo.entryId !== null && photo.entryId !== values.id}>
            <input type="checkbox" name="photoIds" value={photo.id} checked={values.id !== undefined && photo.entryId === values.id} />
            <img src={photoUrl(photo.id, 'thumb')} alt={photo.caption ?? ''} loading="lazy" />
          </label>
        {/each}
      </fieldset>
    {/if}
  {/snippet}

  {#snippet legFields(values: { fromName?: string | null, fromLat?: string | number | null, fromLng?: string | number | null, toName?: string | null, toLat?: string | number | null, toLng?: string | number | null, mode?: string | null, date?: string | null, label?: string | null })}
    <div class="row">
      <label class="grow">
        {t('admin.trips.fields.fromName')}
        <input name="fromName" required value={values.fromName ?? ''} oninput={renamed('from')} />
      </label>
      <label>
        {t('admin.trips.fields.lat')}
        <input name="fromLat" type="number" step="any" min="-90" max="90" value={values.fromLat ?? ''} />
      </label>
      <label>
        {t('admin.trips.fields.lng')}
        <input name="fromLng" type="number" step="any" min="-180" max="180" value={values.fromLng ?? ''} />
      </label>
    </div>
    <div class="row">
      <label class="grow">
        {t('admin.trips.fields.toName')}
        <input name="toName" required value={values.toName ?? ''} oninput={renamed('to')} />
      </label>
      <label>
        {t('admin.trips.fields.lat')}
        <input name="toLat" type="number" step="any" min="-90" max="90" value={values.toLat ?? ''} />
      </label>
      <label>
        {t('admin.trips.fields.lng')}
        <input name="toLng" type="number" step="any" min="-180" max="180" value={values.toLng ?? ''} />
      </label>
    </div>
    <div class="row">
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
      <label class="grow">
        {t('admin.trips.fields.legLabel')}
        <input name="label" value={values.label ?? ''} />
      </label>
    </div>
    <p class="hint">{t('trip.legHint')}</p>
  {/snippet}

  {#snippet stationsForm(stretch: Stretch, values: { stations?: string | null, mode?: string | null })}
    {@const scope = `stations-${stretch.stopId}`}
    <form method="POST" action="?/setStations" class="edit" use:enhance={saveStations}>
      <input type="hidden" name="stopId" value={stretch.stopId} />
      <label>
        {t('trip.stations')}
        <textarea name="stations" rows="2">{values.stations ?? ''}</textarea>
      </label>
      <div class="row">
        <label>
          {t('admin.trips.fields.mode')}
          <select name="mode">
            {#each MODES as option (option)}
              <option value={option} selected={option === (values.mode || 'train')}>{t(`look.modes.${option}`)}</option>
            {/each}
          </select>
        </label>
      </div>
      <p class="hint">{t('trip.stationsHint', { from: stretch.start?.name ?? '', to: stretch.end?.name ?? '' })}</p>
      {#if failed(scope)}
        <p class="error">{failed(scope)?.error}</p>
      {/if}
      <div class="actions">
        <button type="submit" disabled={lookingUp}>
          {lookingUp
            ? t('trip.lookingUp')
            : t('trip.saveStations')}
        </button>
      </div>
    </form>
  {/snippet}

  <!-- The legs of one stretch, each editable in place, then a new leg and, on the way into a stop, its stations -->
  {#snippet stretchPanel(stretch: Stretch)}
    {@const chain = chainOf(stretch)}
    <div class="stretch">
      {#if chain.length}
        <ol class="legs plain-list">
          {#each chain as leg, legIndex (leg.id)}
            {@const scope = `leg-${leg.id}`}
            <li>
              {#if editingLeg === leg.id}
                <form method="POST" action="?/updateLeg" class="edit" use:enhance={closeOnSave(() => editingLeg = null)}>
                  <input type="hidden" name="id" value={leg.id} />
                  {@render stretchFields(stretch)}
                  {@render legFields(failed(scope) ?? leg)}
                  {#if failed(scope)}
                    <p class="error">{failed(scope)?.error}</p>
                  {/if}
                  <div class="actions">
                    <button type="submit">{t('trip.save')}</button>
                    <button type="button" onclick={() => editingLeg = null}>{t('trip.cancel')}</button>
                    <button type="submit" formaction="?/deleteLeg" class="danger" onclick={guardDelete(t('trip.confirmDeleteLeg'))}>{t('trip.deleteLeg')}</button>
                  </div>
                </form>
              {:else}
                <p class="leg">
                  {#if leg.mode}
                    <ModeGlyph mode={leg.mode} label={t(`look.modes.${leg.mode}`)} />
                  {/if}
                  {t('trip.legRoute', { from: leg.fromName, to: leg.toName })}{#if leg.label}, {leg.label}{/if}{#if leg.date}, <time class="when" datetime={leg.date}>{formatDate(leg.date)}</time>{/if}
                </p>
                <div class="tools">
                  <button type="button" class="edit-toggle" onclick={() => editingLeg = leg.id}>{t('trip.edit')}</button>
                  <button type="button" class="edit-toggle" aria-pressed={onMap === leg.id} onclick={() => showOnMap(leg.id)}>{t('trip.onMap')}</button>
                  <form method="POST" action="?/moveLeg" use:enhance>
                    <input type="hidden" name="id" value={leg.id} />
                    <button type="submit" class="edit-toggle" name="direction" value="up" disabled={legIndex === 0}>{t('trip.earlier')}</button>
                    <button type="submit" class="edit-toggle" name="direction" value="down" disabled={legIndex === chain.length - 1}>{t('trip.later')}</button>
                  </form>
                </div>
              {/if}
            </li>
          {/each}
        </ol>
      {:else}
        <p class="hint">{t('trip.noLegs')}</p>
      {/if}

      {#if addingLeg === stretch.key}
        {@const scope = `newLeg-${stretch.key}`}
        <form method="POST" action="?/addLeg" class="edit" use:enhance={closeOnSave(() => addingLeg = null)}>
          <input type="hidden" name="stretch" value={stretch.key} />
          {@render stretchFields(stretch)}
          {@render legFields(failed(scope) ?? freshLeg(stretch))}
          {#if failed(scope)}
            <p class="error">{failed(scope)?.error}</p>
          {/if}
          <div class="actions">
            <button type="submit">{t('trip.save')}</button>
            <button type="button" onclick={() => addingLeg = null}>{t('trip.cancel')}</button>
          </div>
        </form>
      {:else}
        <button type="button" class="edit-toggle" onclick={() => addingLeg = stretch.key}>{t('trip.addLeg')}</button>
      {/if}

      {#if stretch.segment === 'arrive'}
        {@render stationsForm(stretch, failed(`stations-${stretch.stopId}`) ?? {
          stations: stationsOf(chain),
          mode: stretch.mode,
        })}
      {/if}
    </div>
  {/snippet}

  <!-- Which stretch a leg belongs to. The page never moves a leg from one stretch to another -->
  {#snippet stretchFields(stretch: Stretch)}
    <input type="hidden" name="segment" value={stretch.segment} />
    <input type="hidden" name="stopId" value={stretch.stopId ?? ''} />
  {/snippet}

  {#snippet stretchToggle(stretch: Stretch, label: string)}
    {@const count = chainOf(stretch).length}
    <button type="button" class="edit-toggle" aria-expanded={openStretch === stretch.key} onclick={() => toggleStretch(stretch.key)}>
      {label}{#if count}&nbsp;({count}){/if}
    </button>
  {/snippet}

  {#snippet entryCards(entries: typeof data.entries)}
    {#if entries.length}
      <div class="entries">
        {#each entries as entry (entry.id)}
          {@const mark = dateMark(entry.id)}
          {@const scope = `entry-${entry.id}`}
          {#if editingEntry === entry.id}
            <form method="POST" action="?/updateEntry" class="edit" use:enhance={closeOnSave(() => editingEntry = null)}>
              <input type="hidden" name="id" value={entry.id} />
              {@render entryForm(entry)}
              {#if failed(scope)}
                <p class="error">{failed(scope)?.error}</p>
              {/if}
              <div class="actions">
                <button type="submit">{t('trip.save')}</button>
                <button type="button" onclick={() => editingEntry = null}>{t('trip.cancel')}</button>
                <button type="submit" formaction="?/deleteEntry" class="danger" onclick={guardDelete(t('trip.confirmDeleteEntry'))}>{t('trip.deleteEntry')}</button>
              </div>
            </form>
          {:else}
          <Postcard>
            {#if data.owner}
              <button type="button" class="edit-toggle entry-edit" onclick={() => editingEntry = entry.id}>{t('trip.edit')}</button>
            {/if}
            <h3>
              {#if entry.title}
                {entry.title}
              {:else}
                <time datetime={entry.date}>{formatDate(entry.date)}</time>
              {/if}
            </h3>
            <div class="body">
              <!-- eslint-disable-next-line svelte/no-at-html-tags -- owner-authored markdown rendered in the load -->
              {@html entry.html}
            </div>
            {#snippet address()}
              {@const pictures = photosOf(entry.id)}
              {#if pictures.length}
                <Prints
                  photos={pictures}
                  seed={entry.id}
                  onopen={(event, index) => view(event, pictures[index].index)}
                />
              {/if}
              <Stamp tone="sepia" size="small" tilt={4} postmark={mark.postmark} edge={mark.edge}>
                <time datetime={entry.date}>{formatDate(entry.date)}</time>
              </Stamp>
            {/snippet}
          </Postcard>
          {/if}
        {/each}
      </div>
    {/if}
  {/snippet}

  {#snippet addEntry(stopId: number | null, date: string, label: string)}
    {#if addingEntry?.stopId === stopId}
      <form method="POST" action="?/addEntry" class="edit adding" use:enhance={closeOnSave(() => addingEntry = null)}>
        {@render entryForm({ stopId, date })}
        {#if failed('newEntry')}
          <p class="error">{failed('newEntry')?.error}</p>
        {/if}
        <div class="actions">
          <button type="submit">{t('trip.save')}</button>
          <button type="button" onclick={() => addingEntry = null}>{t('trip.cancel')}</button>
        </div>
      </form>
    {:else}
      <button type="button" class="edit-toggle" onclick={() => addingEntry = { stopId }}>{label}</button>
    {/if}
  {/snippet}

  <section>
    <h2>{t('trip.stops')}</h2>

    {#if placed.before.length}
      <div class="aside">
        <h3>{t('trip.beforeStops')}</h3>
        {@render entryCards(placed.before)}
      </div>
    {/if}

    {#if data.stops.length}
      <!-- The pins are drawn in the stamp red, so in here that's the trip's ink. The strings' canvas goes in first, under them -->
      <div class="timeline" style:--stamp={look.color} {@attach strung(strings)}>
        <ol class="itinerary plain-list">
          {#each data.stops as stop, index (stop.id)}
            {@const scope = `stop-${stop.id}`}
            {@const onMap = stop.lat !== null && stop.lng !== null}
            <li id="stop-{stop.id}" class:lit={lit === stop.id}>
              <span class="tip" class:clickable={onMap} data-tip={index} aria-hidden="true" {@attach onMap && pressed(() => locate(stop))}>
                <PushPin kind={stop.base
                  ? 'minor'
                  : 'main'} text={String(numbers.get(stop.id) ?? '')} tilt={tiltFor(index)} color={look.color} />
              </span>

              {#if editingStop === stop.id}
                <form method="POST" action="?/updateStop" class="edit" use:enhance={closeOnSave(() => editingStop = null)}>
                  <input type="hidden" name="id" value={stop.id} />
                  {@render stopFields(stop)}
                  {#if failed(scope)}
                    <p class="error">{failed(scope)?.error}</p>
                  {/if}
                  <div class="actions">
                    <button type="submit">{t('trip.save')}</button>
                    <button type="button" onclick={() => editingStop = null}>{t('trip.cancel')}</button>
                    <button type="submit" formaction="?/deleteStop" class="danger" onclick={guardDelete(t('trip.confirmDeleteStop'))}>{t('trip.deleteStop')}</button>
                  </div>
                </form>
              {:else}
                <div class="info">
                  <h3>
                    {#if onMap}
                      <button type="button" class="locate" title={t('trip.showOnMap')} onclick={() => locate(stop)}>{stop.name}</button>
                    {:else}
                      {stop.name}
                    {/if}{#if stop.country}, {stop.country}<Flag country={stop.country} />{/if}
                  </h3>
                  {#if stop.base}
                    <p class="base-note">{t('trip.base')}</p>
                  {/if}
                  {#if stop.id === data.hereId}
                    <p class="here">{t('trip.here')}</p>
                  {/if}
                  {#if stop.arrivedBy || stop.arriveOn || stop.departOn}
                    <p class="when">
                      {#if stop.arrivedBy}
                        <ModeGlyph mode={stop.arrivedBy} label={t(`look.modes.${stop.arrivedBy}`)} />
                      {/if}
                      {formatDateRange(stop.arriveOn, stop.departOn)}
                    </p>
                  {/if}
                  {#if stop.note}
                    <p>{stop.note}</p>
                  {/if}
                  {#if unplaced(scope)}
                    <p class="hint" role="status">{t('admin.trips.geocodeFailed')}</p>
                  {/if}
                  {#if data.owner}
                    <div class="tools">
                      <button type="button" class="edit-toggle" onclick={() => editingStop = stop.id}>{t('trip.edit')}</button>
                      <form method="POST" action="?/moveStop" use:enhance>
                        <input type="hidden" name="id" value={stop.id} />
                        <button type="submit" class="edit-toggle" name="direction" value="up" disabled={index === 0}>{t('trip.earlier')}</button>
                        <button type="submit" class="edit-toggle" name="direction" value="down" disabled={index === data.stops.length - 1}>{t('trip.later')}</button>
                      </form>
                      {@render stretchToggle(stretchInto(index), index === 0
                        ? t('trip.wayOut')
                        : t('trip.wayHere'))}
                    </div>
                  {/if}
                  {#each data.dayTrips[stop.id] ?? [] as dayTrip (dayTrip.id)}
                    <div class="day-trip">
                      <h4>{dayTrip.title}{#if dayTrip.date}, <time class="when" datetime={dayTrip.date}>{formatDate(dayTrip.date)}</time>{/if}</h4>
                      {#if dayTrip.note}
                        <p>{dayTrip.note}</p>
                      {/if}
                      {#if dayTrip.pins.length}
                        <ol class="pins plain-list">
                          {#each dayTrip.pins as pin, pinIndex (pin.id)}
                            <li><span class="pin-number small" aria-hidden="true">{pin.label}</span>{pin.name}{#if pinIndex < dayTrip.pins.length - 1},{/if}</li>
                          {/each}
                        </ol>
                      {/if}
                    </div>
                  {/each}
                </div>
              {/if}

              {#if data.owner && openStretch === stretchInto(index).key}
                {@render stretchPanel(stretchInto(index))}
              {/if}

              {@render entryCards(placed.byStop.get(stop.id) ?? [])}
              {#if data.owner}
                {@render addEntry(stop.id, stop.arriveOn ?? data.trip.startDate, t('trip.addEntryHere'))}
              {/if}
            </li>
          {/each}
        </ol>
      </div>
    {:else if !data.entries.length}
      <p>{t('trip.noStops')}</p>
    {/if}

    {#if placed.loose.length}
      <div class="aside">
        <h3>{t('trip.alongTheWay')}</h3>
        {@render entryCards(placed.loose)}
      </div>
    {/if}

    {#if data.owner}
      <div class="adds">
        {#if addingStop}
          <form method="POST" action="?/addStop" class="edit adding" use:enhance={closeOnSave(() => addingStop = false)}>
            {@render stopFields({})}
            {#if failed('newStop')}
              <p class="error">{failed('newStop')?.error}</p>
            {/if}
            <div class="actions">
              <button type="submit">{t('trip.save')}</button>
              <button type="button" onclick={() => addingStop = false}>{t('trip.cancel')}</button>
            </div>
          </form>
        {:else}
          <button type="button" class="edit-toggle" onclick={() => addingStop = true}>{t('trip.addStop')}</button>
        {/if}
        {@render addEntry(null, data.trip.startDate, t('trip.addEntry'))}
        {#if wayHome}
          {@render stretchToggle(wayHome, t('trip.wayBack'))}
          {#if openStretch === wayHome.key}
            {@render stretchPanel(wayHome)}
          {/if}
        {/if}
        {#if unplaced('newStop')}
          <p class="hint" role="status">{t('admin.trips.geocodeFailed')}</p>
        {/if}
      </div>
    {/if}
  </section>

  {#if data.checkIns.length}
    <section id="check-ins">
      <h2>{t('trip.checkIns')}</h2>
      <ul class="check-ins plain-list">
        {#each data.checkIns as ping (ping.id)}
          <li>
            <span class="pin-number large now" aria-hidden="true">★</span>
            <div>
              <strong>
                {#if ping.redacted}
                  {ping.country
                    ? t('home.somewhereIn', { country: ping.country })
                    : t('home.somewhere')}<Flag country={ping.country} />
                {:else}
                  {ping.place}{#if ping.country}, {ping.country}<Flag country={ping.country} />{/if}
                {/if}
              </strong>,
              <time class="when" datetime={ping.pingedAt}>{formatRelative(ping.pingedAt, data.now)}</time>
              {#if ping.note}
                <p>{ping.note}</p>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if data.photos.length}
    <section class="gallery">
      <h2>{t('trip.photos')}</h2>
      <div class="photos" {@attach countColumns}>
        {#each shownPhotos as photo, index (photo.id)}
          {@const size = thumbSize(photo)}
          <figure title={photo.stopName ?? undefined} class:held={data.owner && photo.visibility}>
            <a href={photoUrl(photo.id, 'large')} onclick={event => view(event, index)}>
              <img src={photoUrl(photo.id, 'thumb')} alt={photo.caption ?? ''} loading="lazy" width={size.width} height={size.height} />
            </a>
            {#if photo.caption}
              <figcaption>{photo.caption}</figcaption>
            {/if}
            {#if data.owner}
              <!-- Saves as soon as it's picked. Without scripts the button does it -->
              <!-- An icon in the corner for who sees it. The select lies invisible over it, so a tap opens the usual picker -->
              <form method="POST" action="?/photoVisibility" class="seen" use:enhance={() => async ({ update }) => update({ reset: false })}>
                <input type="hidden" name="id" value={photo.id} />
                <span class="seen-glyph" aria-hidden="true">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    {#if photo.visibility === 'private'}
                      <rect x="5" y="11" width="14" height="10" rx="2" />
                      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                    {:else if photo.visibility === 'guests'}
                      <circle cx="9" cy="8" r="3.5" />
                      <path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" />
                      <path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.4c2 .8 3.5 2.8 3.5 5.6" />
                    {:else}
                      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
                      <circle cx="12" cy="12" r="3" />
                    {/if}
                  </svg>
                </span>
                <select
                  name="visibility"
                  aria-label={t('admin.trips.fields.photoVisibility')}
                  title={t(`admin.trips.photoVisibility.${photo.visibility ?? 'all'}`)}
                  onchange={event => event.currentTarget.form?.requestSubmit()}
                >
                  <option value="" selected={!photo.visibility}>{t('admin.trips.photoVisibility.all')}</option>
                  {#each photoVisibilities as visibility (visibility)}
                    <option value={visibility} selected={photo.visibility === visibility}>{t(`admin.trips.photoVisibility.${visibility}`)}</option>
                  {/each}
                </select>
                <noscript><button type="submit" class="edit-toggle">{t('trip.save')}</button></noscript>
              </form>
            {/if}
          </figure>
        {/each}
      </div>
      {#if data.photos.length > columns * ROWS}
        <button type="button" class="all-photos" aria-expanded={allPhotos} onclick={() => allPhotos = !allPhotos}>
          {allPhotos
            ? t('trip.fewerPhotos')
            : t('trip.allPhotos', {
                count: String(data.photos.length),
              })}
        </button>
      {/if}
    </section>

    <PhotoViewer photos={data.photos} bind:index={viewing} owner={data.owner} stops={data.stops} entries={data.entries} />
  {/if}
</main>

<style lang="scss">
  // The paragraph keeps the page's measure, so the tab sits at the column's left edge and not in the middle
  .back {
    margin: 0.5rem 0 1.25rem;

    .return {
      margin: 0;
    }
  }

  h1 {
    margin: 0 0 0.5rem;
  }

  .summary {
    color: var(--ink-soft);
    font-size: 1.1rem;
  }

  .follow {
    margin: 1.25rem 0 0;
    font-family: var(--font-type);
    font-size: 0.95rem;
  }

  // The map and the gallery run nearly the window's width and everything else keeps the page's measure. The dialog is
  // the photo viewer, which sizes itself
  main.page.wide {
    // The site's red, held here before the itinerary turns --stamp into the trip's ink
    --error: var(--stamp);

    max-width: none;

    > :global(:not(.map-wrap, .gallery, dialog)) {
      max-width: 60rem;
      margin-inline: auto;
    }
  }

  // The same strip either side as the map's
  .gallery {
    margin-inline: clamp(0rem, 4vw - 1rem, 2rem);
  }

  // Short of the window's edges, so there's always a strip beside the map to scroll the page by. The map takes the wheel
  // and the drag for itself
  .map-wrap {
    position: relative;
    margin: 2rem clamp(0rem, 4vw - 1rem, 2rem) 0;
    scroll-margin-top: calc(var(--header-height, 3.8rem) + 1rem);

    // A fixed height, since the window's width would make the map's own aspect ratio far too tall
    :global(.map.trip-map) {
      height: clamp(16rem, 50vh, 30rem);
      aspect-ratio: auto;
      transition: height 300ms ease-out;
    }

    &.tall :global(.map.trip-map) {
      height: max(16rem, calc(100dvh - var(--header-height, 3.8rem) - 4rem));
    }
  }

  // A paper tab hanging under the map's bottom edge
  // A slip of paper over the map's corner while I drag a leg about, with the way out of it
  .route-bar {
    position: absolute;
    z-index: 2;
    top: 0.75rem;
    left: 0.75rem;
    max-width: min(22rem, calc(100% - 4.5rem));
    padding: 0.6rem 0.8rem;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--paper-light);
    box-shadow: var(--shadow);

    p {
      margin: 0 0 0.35rem;
    }

    .route-leg {
      font-weight: 600;
    }

    .actions {
      display: flex;
      gap: 0.5rem;
    }
  }

  .map-toggle {
    display: block;
    margin: -1px auto 0;
    padding: 0.2rem 0.9rem 0.3rem;
    border: 1px solid var(--line);
    border-top: 0;
    border-radius: 0 0 var(--radius) var(--radius);
    background: var(--paper-light);
    color: var(--ink-soft);
    font-size: 0.8rem;
  }

  // The canvas with the strings goes in first and the pins stand on top of it
  .timeline {
    position: relative;
    isolation: isolate;
  }

  .itinerary {
    display: grid;
    gap: 2.25rem;

    > li {
      position: relative;
      padding-left: 3.25rem;
      border-radius: var(--radius);
      outline: 3px solid transparent;
      outline-offset: 6px;
      transition: outline-color 400ms ease-out;
    }

    // What a pin on the map pointed at, or the stop I picked to see on the map
    > .lit {
      outline-color: var(--gold);
    }

    > li > .edit-toggle {
      margin: 1rem 0 0;
    }
  }

  // The needle tip, with the head standing up and left of it beside the stop's name. Every other pin is pushed in a
  // little further over, so the string runs down the list in a gentle zigzag
  .tip {
    position: absolute;
    top: 2.1rem;
    left: 1.55rem;
    z-index: 1;

    li:nth-child(even) > & {
      left: 2.15rem;
    }

    &.clickable {
      cursor: pointer;
    }

    :global(.head) {
      transition: scale 120ms ease-out;
    }

    &.clickable:hover :global(.head) {
      scale: 1.15;
    }
  }

  .info {
    h3 {
      margin: 0.1rem 0 0.2rem;
    }

    p {
      margin: 0 0 0.25rem;
    }
  }

  // The stop's name, a button that reads as the heading it sits in
  .locate {
    padding: 0;
    border: 0;
    border-radius: 0;
    background: none;
    font-size: inherit;
    letter-spacing: inherit;
    text-align: start;
    text-decoration: underline dotted var(--line);
    text-underline-offset: 0.2em;

    &:hover:not(:disabled) {
      background: none;
      color: var(--stamp);
    }
  }

  .tools {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin: 0.35rem 0 0;

    form {
      display: flex;
      gap: 0.4rem;
    }
  }

  // The legs of a stretch under the stop they lead into, set off like a day trip but in the line colour
  .stretch {
    display: grid;
    gap: 0.6rem;
    justify-items: start;
    margin: 0.75rem 0 0;
    padding-left: 0.75rem;
    border-left: 2px dashed var(--line);

    > .edit,
    > .legs {
      justify-self: stretch;
      margin: 0;
    }

    .hint {
      margin: 0;
    }
  }

  .adds > .stretch {
    flex-basis: 100%;
  }

  .legs {
    display: grid;
    gap: 0.5rem;

    .tools {
      margin: 0.15rem 0 0;
    }
  }

  .leg {
    margin: 0;
    font-size: 0.95rem;
  }

  // Entries that don't sit under any stop, before the first or with nothing to place them by
  .aside {
    margin: 0 0 2rem;
    padding-left: 3.25rem;

    h3 {
      margin: 0 0 0.75rem;
      color: var(--sepia);
      font-size: 1rem;
    }
  }

  .adds {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: flex-start;
    margin: 2rem 0 0;
    padding-left: 3.25rem;

    > .adding {
      flex-basis: 100%;
    }
  }

  .hint {
    color: var(--ink-soft);
    font-family: var(--font-type);
    font-size: 0.8rem;
  }

  @media (width < 40rem) {
    .itinerary > li,
    .aside,
    .adds {
      padding-left: 2.75rem;
    }

    .tip {
      left: 1.35rem;

      li:nth-child(even) > & {
        left: 1.85rem;
      }
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .map-wrap :global(.map.trip-map),
    .tip :global(.head) {
      transition: none;
    }
  }

  // Editing in place: plain forms on the same paper, and quiet buttons that only I ever see
  .edit {
    display: grid;
    gap: 0.6rem;
    margin: 0 0 1rem;

    // Mine from the foot of a stop or the list, with a little air above
    &.adding {
      margin-top: 1rem;
    }

    label {
      display: grid;
      gap: 0.2rem;
      font-family: var(--font-type);
      font-size: 0.8rem;
    }

    input,
    textarea,
    select {
      font: inherit;
      font-family: var(--font-body, inherit);
      font-size: 0.95rem;
    }
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;

    > .grow {
      flex: 1 1 12rem;
    }
  }

  .edit .check {
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }

  .actions {
    display: flex;
    gap: 0.5rem;
  }

  .error {
    margin: 0;
    color: var(--error);
  }

  .danger {
    margin-inline-start: auto;
    color: var(--error);
  }

  .edit-toggle {
    padding: 0.15rem 0.5rem;
    border: 1px dashed var(--line);
    border-radius: 4px;
    background: none;
    color: var(--ink-soft);
    font-family: var(--font-type);
    font-size: 0.75rem;
    cursor: pointer;
  }

  .entry-edit {
    float: inline-end;
  }

  .picker {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(4.5rem, 1fr));
    gap: 0.4rem;
    margin: 0;
    padding: 0.5rem;
    border: 1px dashed var(--line);

    legend {
      font-family: var(--font-type);
      font-size: 0.8rem;
    }

    label {
      position: relative;
      display: block;
    }

    input {
      position: absolute;
      top: 0.2rem;
      left: 0.2rem;
    }

    img {
      display: block;
      width: 100%;
      aspect-ratio: 1;
      object-fit: cover;
      border-radius: 2px;
    }

    label:has(input:checked) img {
      outline: 2px solid var(--stamp);
    }

    .taken img {
      opacity: 0.45;
    }
  }

  .base-note {
    color: var(--ink-soft);
    font-family: var(--font-type);
    font-size: 0.8rem;
  }

  .here {
    color: var(--stamp);
    font-family: var(--font-type);
    font-size: 0.85rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .day-trip {
    margin: 0.6rem 0 0;
    padding-left: 0.75rem;
    border-left: 2px dotted var(--sepia);

    h4 {
      margin: 0 0 0.15rem;
      font-family: var(--font-type);
      font-size: 1rem;
      font-weight: 400;
    }

    .when {
      font-family: var(--font-body);
    }
  }

  .pins {
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem 0.6rem;
    margin: 0;
    color: var(--sepia);
    font-size: 0.95rem;

    li {
      display: flex;
      gap: 0.3rem;
      align-items: center;
    }
  }

  .check-ins {
    display: grid;
    gap: 0.75rem;

    li {
      display: grid;
      grid-template-columns: 2rem minmax(0, 1fr);
      gap: 0.75rem;
      align-items: baseline;
    }

    strong {
      font-family: var(--font-type);
      font-weight: 400;
    }

    p {
      margin: 0.1rem 0 0;
    }
  }

  .when {
    color: var(--sepia);
    font-size: 0.95rem;
  }

  .entries {
    display: grid;
    gap: 1.75rem;
    margin: 1.25rem 0 0;

    h3 {
      margin: 0 0 0.25rem;
    }
  }

  .body {
    margin-top: 0.75rem;

    > :global(:last-child) {
      margin-bottom: 0;
    }
  }

  .photos {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
    gap: 1.25rem;
    // Each print as tall as its own photo, so a landscape one next to a portrait doesn't sit in a stretched frame
    align-items: start;
  }

  figure {
    position: relative;
    margin: 0;
    padding: 0.5rem 0.5rem 0;
    border: 1px solid var(--line);
    background: var(--paper-light);
    box-shadow: var(--shadow);

    &:nth-child(odd) {
      rotate: -0.8deg;
    }

    &:nth-child(even) {
      rotate: 0.8deg;
    }

    a {
      display: block;
    }
  }

  img {
    display: block;
    width: 100%;
    max-width: 100%;
    height: auto;
  }

  figcaption {
    padding: 0.35rem 0.1rem 0.45rem;
    color: var(--sepia);
    font-family: var(--font-type);
    font-size: 0.8rem;
    line-height: 1.3;
  }

  figure:not(:has(figcaption)) {
    padding-bottom: 0.5rem;
  }

  // A photo held back from some readers, so I can tell at a glance which ones aren't shown to everyone
  figure.held {
    border-style: dashed;
    border-color: var(--ink-soft);
  }

  // A small paper disc in the photo's top corner
  .seen {
    position: absolute;
    top: 0.85rem;
    right: 0.85rem;
    width: 1.9rem;
    height: 1.9rem;

    .seen-glyph {
      display: grid;
      place-items: center;
      width: 100%;
      height: 100%;
      border-radius: 50%;
      background: color-mix(in srgb, var(--paper-light) 90%, transparent);
      color: var(--ink);
      box-shadow: var(--shadow);
      pointer-events: none;
    }

    select {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      opacity: 0;
      cursor: pointer;
    }

    // The invisible select takes the focus, so its ring goes on the disc that shows
    &:has(select:focus-visible) .seen-glyph {
      outline: 2px solid var(--ink);
      outline-offset: 2px;
    }
  }

  .all-photos {
    display: block;
    margin: 1.5rem auto 0;
    padding: 0.45rem 1.1rem;
    border: 1.5px dashed var(--line);
    border-radius: var(--radius);
    background: none;
    color: var(--ink-soft);
    font-family: var(--font-type);
    font-size: 0.95rem;
    cursor: pointer;

    &:hover,
    &:focus-visible {
      background: var(--paper-light);
      color: var(--ink);
    }
  }
</style>
