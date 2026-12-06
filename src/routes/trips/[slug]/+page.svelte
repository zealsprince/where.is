<script lang="ts">
  import type { SubmitFunction } from '$app/forms'
  import type { Attachment } from 'svelte/attachments'
  import type { Marker, Pin } from '#lib/map/bounds.ts'
  import type { PinTarget } from '#lib/map/pins.ts'
  import type { SendStretch, Stretch, StretchEnd } from '#lib/stretch.svelte.ts'
  import type { PageProps } from './$types'
  import { deserialize, enhance } from '$app/forms'
  import { afterNavigate, invalidateAll } from '$app/navigation'
  import { resolve } from '$app/paths'
  import { untrack } from 'svelte'
  import Flag from '#lib/components/Flag.svelte'
  import LinkPreview from '#lib/components/LinkPreview.svelte'
  import PhotoViewer from '#lib/components/PhotoViewer.svelte'
  import ModeGlyph from '#lib/components/postal/ModeGlyph.svelte'
  import Postcard from '#lib/components/Postcard.svelte'
  import Prints from '#lib/components/Prints.svelte'
  import PushPin from '#lib/components/PushPin.svelte'
  import Stamp from '#lib/components/Stamp.svelte'
  import StretchLadder from '#lib/components/StretchLadder.svelte'
  import ToolGlyph from '#lib/components/ToolGlyph.svelte'
  import TripMap from '#lib/components/TripMap.svelte'
  import VisibilityMenu from '#lib/components/VisibilityMenu.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { placeEntries } from '#lib/itinerary.ts'
  import { dateMark, MODES, tripLook } from '#lib/look.ts'
  import { dayTripRoutes, stopNumbers } from '#lib/map/bounds.ts'
  import { tiltFor } from '#lib/map/pins.ts'
  import { strung } from '#lib/map/strung.ts'
  import { buildThreads, exactStretch } from '#lib/map/threads.ts'
  import { photosByEntry, photoUrl, thumbSize } from '#lib/photos.ts'
  import { StretchDraft } from '#lib/stretch.svelte.ts'

  const { data, form }: PageProps = $props()
  const { t, formatDate, formatDateRange, formatRelative } = useI18n()

  // Editing in place, mine alone: the header, or one stop or entry at a time
  let editingTrip = $state(false)
  let editingStop = $state<number | null>(null)
  let addingStop = $state(false)
  let editingEntry = $state<number | null>(null)
  // A new entry starts at the stop I asked from, or at none when I asked from the foot of the list
  let addingEntry = $state<{ stopId: number | null } | null>(null)
  // The stop whose photo upload is open, and what the last upload at a stop brought back
  let addingPhotos = $state<number | null>(null)
  let uploading = $state(false)
  let uploaded = $state<{ stopId: number, added: number, failures: { name: string, error: string }[] } | null>(null)
  // The legs of one stretch at a time: the way out, the way into a stop, or the way home
  let openStretch = $state<string | null>(null)
  // The one leg I'm dragging about on the map, and how its last drop went
  // The stretch I'm editing, in the list and on the map at once
  let draft = $state.raw<StretchDraft | null>(null)

  // Every change to a stretch saves at once. It comes back with what went wrong, or null once the page has the new legs
  const sendStretch: SendStretch = async (stretch, ladder) => {
    const body = new FormData()
    body.set('stretch', stretch.key)
    body.set('segment', stretch.segment)
    body.set('stopId', String(stretch.stopId ?? ''))
    body.set('ladder', ladder)

    try {
      const response = await fetch('?/setStretch', {
        method: 'POST',
        body,
        headers: { 'x-sveltekit-action': 'true' },
      })
      const result = deserialize(await response.text())
      if (result.type === 'failure')
        return String(result.data?.error ?? t('trip.rerouteFailed'))
      if (result.type === 'error')
        return String(result.error?.message ?? t('trip.rerouteFailed'))
    }
    catch {
      return t('trip.rerouteFailed')
    }

    await invalidateAll()
    return null
  }

  // A save that went through closes its form, one that didn't keeps it open with the error under it
  const closeOnSave = (close: () => void): SubmitFunction => () => async ({ result, update }) => {
    await update({ reset: false })
    if (result.type === 'success')
      close()
  }

  // Stays open while any file came back refused, so I can see which and why
  const upload = (stopId: number): SubmitFunction => () => {
    uploading = true
    return async ({ result, update }) => {
      await update({ reset: false })
      uploading = false
      if (result.type !== 'success')
        return

      const { added = 0, failures = [] } = (result.data ?? {}) as { added?: number, failures?: { name: string, error: string }[] }
      uploaded = { stopId, added, failures }
      if (!failures.length)
        addingPhotos = null
    }
  }

  const guardDelete = (question: string) => (event: MouseEvent) => {
    // eslint-disable-next-line no-alert -- a native prompt is enough to guard one delete
    if (!confirm(question))
      event.preventDefault()
  }

  const failed = (scope: string) => form?.scope === scope && 'error' in form
    ? form
    : null

  // A save that went through without finding the place on the map, so I know to add the coordinates by hand
  const unplaced = (scope: string) => form?.scope === scope && 'geocodeFailed' in form && form.geocodeFailed

  const look = $derived(tripLook(data.trip))

  // Every country the trip goes through, in the order it reaches them. A trip in one country stamps it on the header
  // and leaves it off each place, where it'd only say the same thing again
  const countries = $derived([
    ...new Set(data.stops.flatMap(stop => stop.country ?? [])),
  ])
  const onlyCountry = $derived(countries.length === 1
    ? countries[0]
    : null)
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

  // A stop's pin and its day trip pins lead to that stop in the list, the check-in star to the check-ins
  function jump({ kind, id }: PinTarget) {
    lit = kind === 'now'
      ? undefined
      : id

    document.getElementById(kind === 'now'
      ? 'check-ins'
      : `stop-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  // Arriving on a stop's link, from the home page's preview of the trip, picks that stop as if from the list
  afterNavigate(({ to }) => {
    const id = Number(to?.url.hash.match(/^#stop-(\d+)$/)?.[1])
    const stop = id && data.stops.find(stop => stop.id === id)
    if (stop)
      locate(stop)
  })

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

  // Each entry's photos, in the trip's order, with where they sit in the viewer's list
  const byEntry = $derived(photosByEntry(data.photos))
  const photosOf = (entryId: number) => byEntry.get(entryId) ?? []

  // Two full rows to start with. How many fit across is read off the grid itself, since that depends on the window
  const ROWS = 2
  let columns = $state(6)
  let allPhotos = $state(false)
  const shownPhotos = $derived(allPhotos
    ? data.photos
    : data.photos.slice(0, columns * ROWS))

  // With every photo on show they're laid out under the entries they belong to, the rest at the end. A photo on
  // an entry this reader can't see goes with the rest
  const galleryGroups = $derived.by(() => {
    const groups = data.entries.flatMap(entry => photosOf(entry.id).length
      ? [
          {
            key: `entry-${entry.id}`,
            title: entry.title ?? formatDate(entry.date),
            photos: photosOf(entry.id),
          },
        ]
      : [])
    const shown = new Set(data.entries.map(entry => entry.id))
    const loose = data.photos.flatMap((photo, index) => photo.entryId === null || !shown.has(photo.entryId)
      ? [
          { ...photo, index },
        ]
      : [])

    return loose.length
      ? [
          ...groups,
          {
            key: 'loose',
            title: t('trip.otherPhotos'),
            photos: loose,
          },
        ]
      : groups
  })
  const grouped = $derived(galleryGroups.length > 1 && shownPhotos.length === data.photos.length)

  // How wide a print is in a full row, so a short row can keep that size and sit in the middle
  let track = $state(0)
  const short = $derived(shownPhotos.length < columns)

  // Worked out the way auto-fill does it, from the 10rem least and the gap. Read off the grid instead, a short row
  // would report its own few columns and never grow back
  const countColumns: Attachment<HTMLElement> = (grid) => {
    const observer = new ResizeObserver(() => {
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
      const gap = 1.25 * rem
      columns = Math.max(1, Math.floor((grid.clientWidth + gap) / (10 * rem + gap)))
      track = (grid.clientWidth - gap * (columns - 1)) / columns
    })
    observer.observe(grid)
    return () => observer.disconnect()
  }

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

  const endOf = ({ name, lat, lng }: StretchEnd): StretchEnd => ({ name, lat, lng })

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

  // The stretch a key names now, from the itinerary as it stands
  function stretchFor(key: string): Stretch | null {
    if (key === 'back')
      return wayHome

    const index = key === 'out'
      ? 0
      : data.stops.findIndex(stop => `arrive-${stop.id}` === key)
    return index >= 0 && index < data.stops.length
      ? stretchInto(index)
      : null
  }

  // The way out starts at home and the way home ends there, unless I've said otherwise
  const homeEnd = (stretch: Stretch) => stretch.segment === 'out'
    ? data.homeEnds?.from ?? null
    : stretch.segment === 'back'
      ? data.homeEnds?.to ?? null
      : null

  function toggleStretch(key: string) {
    openStretch = openStretch === key
      ? null
      : key
    const stretch = openStretch && stretchFor(openStretch)
    draft = stretch
      ? new StretchDraft(stretch, sendStretch)
      : null
  }

  function closeStretch() {
    openStretch = null
    draft = null
  }

  // The draft follows the legs the page loads, a save of its own included
  $effect(() => {
    const current = draft
    const stretch = current && stretchFor(current.stretch.key)
    if (!current || !stretch)
      return

    const chain = chainOf(stretch)
    const home = homeEnd(stretch)
    untrack(() => current.load(stretch, chain, home))
  })

  let viewing: number | null = $state(null)
  // The entry whose photos the viewer was opened on, so it runs through those and not the whole trip. Null is all
  let viewingEntry = $state<number | null>(null)

  const viewerPhotos = $derived(viewingEntry === null
    ? data.photos
    : photosOf(viewingEntry))

  // Without scripts the thumbnail is a plain link to the large file. A click with a modifier is someone asking for a new tab, so that stays a link too
  function view(event: MouseEvent, index: number, entryId: number | null = null) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return

    event.preventDefault()
    viewingEntry = entryId
    viewing = index
  }

  // Shut, the viewer forgets the entry it was on
  $effect(() => {
    if (viewing === null)
      viewingEntry = null
  })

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
      {#if countries.length}
        <span class="flags">
          {#each countries as country, index (country)}
            <Stamp variant="postage" color={look.color} size="small" tilt={index % 2
              ? 3
              : -2}><Flag {country} variant="stamp" />{country}</Stamp>
          {/each}
        </span>
      {/if}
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
    <!-- While I edit a stretch the map stays pinned above the list, so I can work in both at once -->
    <div class="map-wrap" class:tall class:editing={draft !== null} bind:this={mapWrap}>
      <TripMap class="trip-map" stops={pins} {markers} dayTrips={routes} legs={data.legs} homes={data.home
        ? [data.home]
        : []} homeFor={data.trip.id} {spot} onselect={jump} editing={draft?.shape ?? null} onstretch={change => draft?.apply(change)} />
      {#if draft}
        {@const [first, last] = [
          draft.rungs[0],
          draft.rungs.at(-1),
        ]}
        <div class="route-bar" role="status">
          <p class="route-leg">{t('trip.legRoute', { from: first?.name || '?', to: last?.name || '?' })}</p>
          <p class="hint">
            {#if draft.saving}
              {t('trip.routing')}
            {:else if draft.error}
              <span class="error">{draft.error}</span>
            {:else if draft.shape}
              {t('trip.routeHint')}
            {:else}
              {t('trip.routeHintUnplaced')}
            {/if}
          </p>
          <div class="actions">
            <button type="button" onclick={closeStretch}>{t('trip.doneOnMap')}</button>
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

  <!-- One stretch of travel as a route ladder, the places in order with a leg between each pair -->
  {#snippet stretchPanel(stretch: Stretch)}
    {#if draft && draft.stretch.key === stretch.key}
      <StretchLadder {draft} />
    {/if}
  {/snippet}

  <!-- Under a stop it is a glyph and a count beside the other tools. At the foot of the list it keeps its words -->
  {#snippet stretchToggle(stretch: Stretch, label: string, spelled: boolean)}
    {@const count = chainOf(stretch).length}
    <button type="button" class="glyph-button" aria-expanded={openStretch === stretch.key} title={label} aria-label={label} onclick={() => toggleStretch(stretch.key)}>
      <ToolGlyph tool="route" />{#if spelled}{label}{/if}{#if count}{spelled
        ? ` (${count})`
        : count}{/if}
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
                  onopen={(event, index) => view(event, index, entry.id)}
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

  {#snippet addPhotos(stopId: number)}
    {#if addingPhotos === stopId}
      {@const here = data.entries.filter(entry => entry.stopId === stopId)}
      <form method="POST" action="?/addPhotos" enctype="multipart/form-data" class="edit adding" use:enhance={upload(stopId)}>
        <input type="hidden" name="stopId" value={stopId} />
        <label>
          {t('trip.photoFiles')}
          <input type="file" name="photos" accept="image/jpeg,image/png,image/webp" multiple required />
        </label>
        {#if here.length}
          <label>
            {t('admin.trips.fields.photoEntry')}
            <select name="entryId">
              <option value="">{t('admin.trips.noEntry')}</option>
              {#each here as entry (entry.id)}
                <option value={entry.id}>{entry.title ?? formatDate(entry.date)}</option>
              {/each}
            </select>
          </label>
        {/if}
        {#if failed('newPhotos')}
          <p class="error">{failed('newPhotos')?.error}</p>
        {/if}
        {#if uploaded?.stopId === stopId && uploaded.failures.length}
          <ul class="error">
            {#each uploaded.failures as failure, at (at)}
              <li>{failure.name}: {failure.error}</li>
            {/each}
          </ul>
        {/if}
        <div class="actions">
          <button type="submit" disabled={uploading}>{uploading
            ? t('trip.uploading')
            : t('trip.upload')}</button>
          <button type="button" onclick={() => addingPhotos = null}>{t('trip.cancel')}</button>
        </div>
      </form>
    {:else}
      <button type="button" class="edit-toggle" onclick={() => {
        addingPhotos = stopId
        uploaded = null
      }}>{t('trip.addPhotosHere')}</button>
      {#if uploaded?.stopId === stopId && uploaded.added}
        <span class="uploaded" role="status">{t('trip.photosAdded', {
          count: String(uploaded.added),
        })}</span>
      {/if}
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
                  <div class="title">
                    <h3>
                      {#if onMap}
                        <button type="button" class="locate" title={t('trip.showOnMap')} onclick={() => locate(stop)}>{stop.name}</button>
                      {:else}
                        {stop.name}
                      {/if}{#if stop.country && stop.country !== onlyCountry}, {stop.country}<Flag country={stop.country} />{/if}
                    </h3>
                    {#if data.owner}
                      {@const wayIn = stretchInto(index)}
                      <div class="tools" class:held={openStretch === wayIn.key}>
                        <button type="button" class="glyph-button" title={t('trip.edit')} aria-label={t('trip.edit')} onclick={() => editingStop = stop.id}>
                          <ToolGlyph tool="edit" />
                        </button>
                        <form method="POST" action="?/moveStop" use:enhance>
                          <input type="hidden" name="id" value={stop.id} />
                          <button type="submit" class="glyph-button" name="direction" value="up" disabled={index === 0} title={t('trip.earlier')} aria-label={t('trip.earlier')}>
                            <ToolGlyph tool="up" />
                          </button>
                          <button type="submit" class="glyph-button" name="direction" value="down" disabled={index === data.stops.length - 1} title={t('trip.later')} aria-label={t('trip.later')}>
                            <ToolGlyph tool="down" />
                          </button>
                        </form>
                        {@render stretchToggle(wayIn, index === 0
                          ? t('trip.wayOut')
                          : t('trip.wayHere'), false)}
                      </div>
                    {/if}
                  </div>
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
                  {#each data.dayTrips[stop.id] ?? [] as dayTrip (dayTrip.id)}
                    <div class="day-trip" title={t('trip.dayTripHint')}>
                      <h4>
                        {#if dayTrip.mode}
                          <ModeGlyph mode={dayTrip.mode} label={t(`look.modes.${dayTrip.mode}`)} />
                        {/if}
                        {dayTrip.title}{#if dayTrip.date}, <time class="when" datetime={dayTrip.date}>{formatDate(dayTrip.date)}</time>{/if}
                      </h4>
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
                {@render addPhotos(stop.id)}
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
          {@render stretchToggle(wayHome, t('trip.wayBack'), true)}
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
      <p class="intro">{t('trip.checkInsIntro')}</p>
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
                  {ping.place}{#if ping.country && ping.country !== onlyCountry}, {ping.country}<Flag country={ping.country} />{/if}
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

      {#snippet print(photo: (typeof data.photos)[number], index: number)}
        {@const size = thumbSize(photo)}
        <figure title={photo.stopName ?? undefined} class:held={data.owner && photo.visibility}>
          <a href={photoUrl(photo.id, 'large')} onclick={event => view(event, index)}>
            <img src={photoUrl(photo.id, 'thumb')} alt={photo.caption ?? ''} loading="lazy" width={size.width} height={size.height} />
          </a>
          {#if photo.caption}
            <figcaption>{photo.caption}</figcaption>
          {/if}
          {#if data.owner}
            <!-- A disc in the corner for who sees it, opening onto the three choices. Saves as soon as one's picked -->
            <form method="POST" action="?/photoVisibility" class="seen" use:enhance={() => async ({ update }) => update({ reset: false })}>
              <input type="hidden" name="id" value={photo.id} />
              <VisibilityMenu value={photo.visibility ?? null} />
            </form>
          {/if}
        </figure>
      {/snippet}

      {#if grouped}
        {#each galleryGroups as group (group.key)}
          {@const few = group.photos.length < columns}
          <h3 class="group">{group.title}</h3>
          <div class="photos" class:short={few} style:--track={few
            ? `${track}px`
            : undefined} {@attach countColumns}>
            {#each group.photos as photo (photo.id)}
              {@render print(photo, photo.index)}
            {/each}
          </div>
        {/each}
      {:else}
        <div class="photos" class:short style:--track={short
          ? `${track}px`
          : undefined} {@attach countColumns}>
          {#each shownPhotos as photo, index (photo.id)}
            {@render print(photo, index)}
          {/each}
        </div>
      {/if}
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

    <PhotoViewer photos={viewerPhotos} bind:index={viewing} owner={data.owner} stops={data.stops} entries={data.entries} />
  {/if}
</main>

<style lang="scss">
  // A sheet of country stamps, side by side even where the address column stacks the rest
  .flags {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    justify-content: flex-end;
  }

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

  // Pinned under the header while I edit a stretch, and taller than usual, since the map is where most of the editing
  // happens. The list scrolls up beneath it
  .map-wrap.editing {
    position: sticky;
    top: var(--header-height, 3.8rem);
    z-index: 4;

    :global(.map.trip-map) {
      height: clamp(20rem, 60svh, 44rem);
    }

    .map-toggle {
      display: none;
    }
  }

  // A strip of paper along the map's bottom edge while I edit a stretch, with the way out of it. Under the map and not
  // over it, so none of the stretch hides behind it
  .route-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1rem;
    align-items: center;
    margin-top: -1px;
    padding: 0.5rem 0.8rem;
    border: 1px solid var(--line);
    border-radius: 0 0 var(--radius) var(--radius);
    background: var(--paper-light);
    box-shadow: var(--shadow);

    p {
      margin: 0;
    }

    .route-leg {
      font-weight: 600;
    }

    .hint {
      flex: 1 1 18rem;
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

  // The stop's name with my editing tools beside it. On a phone they're always there, over on the right
  .title {
    display: flex;
    gap: 0.5rem 0.75rem;
    align-items: center;

    h3 {
      min-width: 0;
    }
  }

  .tools {
    display: flex;
    flex: none;
    gap: 0.3rem;
    margin-inline-start: auto;

    form {
      display: flex;
      gap: 0.3rem;
    }
  }

  // Where there's a pointer they sit right after the name and wait until I'm on the stop, or its way in is open
  @media (hover: hover) and (min-width: 48rem) {
    .tools {
      margin-inline-start: 0;
      opacity: 0;
      transition: opacity 120ms ease-out;
    }

    .itinerary > li:hover .tools,
    .title:focus-within .tools,
    .tools.held {
      opacity: 1;
    }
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

    > .adding,
    > :global(.ladder) {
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

  .uploaded {
    margin-inline-start: 0.5rem;
    color: var(--ink-soft);
    font-size: 0.8rem;
  }

  .intro {
    margin: -0.5rem 0 1rem;
    color: var(--ink-soft);
    font-size: 0.9rem;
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

    // Too few to fill a row: each print stays the size it'd be in a full one, and the row sits in the middle
    &.short {
      grid-template-columns: repeat(auto-fit, var(--track));
      justify-content: center;
    }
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

  // A photo with its menu open sits over the ones beside it, which each tilt in a layer of their own
  figure:has(.seen :global([aria-expanded='true'])) {
    z-index: 5;
  }

  // A small paper disc in the photo's top corner
  .seen {
    position: absolute;
    top: 0.85rem;
    right: 0.85rem;
    width: 1.9rem;
    height: 1.9rem;
  }

  .group {
    margin: 1.75rem 0 0.75rem;
    color: var(--sepia);
    font-family: var(--font-type);
    font-size: 0.85rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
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
