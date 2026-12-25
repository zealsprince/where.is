<script lang="ts">
  import type { SubmitFunction } from '$app/forms'
  import type { Attachment } from 'svelte/attachments'
  import type { Pin } from '#lib/map/bounds.ts'
  import type { PinTarget } from '#lib/map/pins.ts'
  import type { SendStretch, Stretch, StretchEnd } from '#lib/stretch.svelte.ts'
  import type { PageProps } from './$types'
  import { deserialize, enhance } from '$app/forms'
  import { afterNavigate, invalidateAll } from '$app/navigation'
  import { resolve } from '$app/paths'
  import { page } from '$app/state'
  import { untrack } from 'svelte'
  import { MediaQuery } from 'svelte/reactivity'
  import Empty from '#lib/components/Empty.svelte'
  import Flag from '#lib/components/Flag.svelte'
  import DateRange from '#lib/components/form/DateRange.svelte'
  import MetadataChoice from '#lib/components/form/MetadataChoice.svelte'
  import ModeChoice from '#lib/components/form/ModeChoice.svelte'
  import More from '#lib/components/form/More.svelte'
  import VisibilityChoice from '#lib/components/form/VisibilityChoice.svelte'
  import Where from '#lib/components/form/Where.svelte'
  import LinkPreview from '#lib/components/LinkPreview.svelte'
  import PhotoPicker from '#lib/components/PhotoPicker.svelte'
  import PhotoViewer from '#lib/components/PhotoViewer.svelte'
  import ModeGlyph from '#lib/components/postal/ModeGlyph.svelte'
  import Postcard from '#lib/components/Postcard.svelte'
  import Prints from '#lib/components/Prints.svelte'
  import PushPin from '#lib/components/PushPin.svelte'
  import Stamp from '#lib/components/Stamp.svelte'
  import StretchLadder from '#lib/components/StretchLadder.svelte'
  import ToolGlyph from '#lib/components/ToolGlyph.svelte'
  import TripGallery from '#lib/components/TripGallery.svelte'
  import TripMap from '#lib/components/TripMap.svelte'
  import { dropZone } from '#lib/drag.ts'
  import { useI18n } from '#lib/i18n/context.ts'
  import { interleave, placeEntries } from '#lib/itinerary.ts'
  import { dateMark, tripLook } from '#lib/look.ts'
  import { dayTripRoutes, stopNumbers } from '#lib/map/bounds.ts'
  import { tiltFor } from '#lib/map/pins.ts'
  import { strung } from '#lib/map/strung.ts'
  import { buildThreads, exactStretch } from '#lib/map/threads.ts'
  import { photosByEntry, photoUrl } from '#lib/photos.ts'
  import { POSTCARDS } from '#lib/postcards.ts'
  import { spaceName } from '#lib/spaces.ts'
  import { StretchDraft } from '#lib/stretch.svelte.ts'
  import { failureText, toast } from '#lib/toast.svelte.ts'

  const { data, form }: PageProps = $props()
  const i18n = useI18n()
  const { t, formatDate, formatDateRange } = i18n

  // Editing in place, mine alone: the header, or one stop or entry at a time. Each starts undefined, untouched, and
  // while it is the form whose save failed is the one open. That's how a save sent without JavaScript comes back to
  // its own form with what was typed in it
  let editingTrip = $state<boolean>()
  let editingStop = $state<number | null>()
  let addingStop = $state<boolean>()
  let editingEntry = $state<number | null>()
  // A new entry starts at the stop I asked from, or at none when I asked from the foot of the list
  let addingEntry = $state<{ stopId: number | null } | null>()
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
    body.set('dayTripId', String(stretch.dayTripId ?? ''))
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
      // A thrown error would swap the page for the error screen and lose the form, so it's a toast instead
      if (result.type === 'error') {
        uploading = false
        toast(failureText(result, t), 'error')
        return
      }

      await update({ reset: false })
      uploading = false
      if (result.type !== 'success')
        return

      const { added = 0, failures = [] } = (result.data ?? {}) as { added?: number, failures?: { name: string, error: string }[] }
      uploaded = { stopId, added, failures }
      if (added) {
        toast(t('trip.photosAdded', {
          count: String(added),
        }))
      }
      if (!failures.length)
        addingPhotos = null
    }
  }

  // The wall moves the print at once and saves it in turn with its own drops
  let gallery = $state<TripGallery>()

  const guardDelete = (question: string) => (event: MouseEvent) => {
    // eslint-disable-next-line no-alert -- a native prompt is enough to guard one delete
    if (!confirm(question))
      event.preventDefault()
  }

  const failed = (scope: string) => form?.scope === scope && 'error' in form
    ? form
    : null

  const tripOpen = $derived(editingTrip ?? Boolean(failed('trip')))
  const tripValues = () => failed('trip') ?? data.trip
  const newStopOpen = $derived(addingStop ?? Boolean(failed('newStop')))
  const stopOpen = (id: number) => editingStop === undefined
    ? Boolean(failed(`stop-${id}`))
    : editingStop === id
  const entryOpen = (id: number) => editingEntry === undefined
    ? Boolean(failed(`entry-${id}`))
    : editingEntry === id
  // A failed new entry comes back under the stop it was sent for
  const newEntryAt = $derived.by(() => {
    if (addingEntry !== undefined)
      return addingEntry

    const sent = failed('newEntry')
    return sent && 'stopId' in sent
      ? { stopId: Number(sent.stopId) || null }
      : null
  })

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

  const pins = $derived(data.stops.flatMap(({ id, name, lat, lng, position, arrivedBy, base, stopover }): Pin[] =>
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
            stopover,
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
  // Under a finger the map is as wide as the page and would catch every scroll past it. Editing a stretch pins it, and
  // then a finger on it means the map
  const roams = new MediaQuery('(min-width: 48rem) and (pointer: fine)')

  // A stop's pin and its day trip pins lead to that stop in the list
  function jump({ kind, id }: PinTarget) {
    if (kind === 'now')
      return

    lit = id
    document.getElementById(`stop-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  // Arriving on a stop's link, from the home page's preview of the trip, picks that stop as if from the list
  afterNavigate(({ to, shallow }) => {
    // Opening a photo or the big map only adds a step for Back, it doesn't arrive anywhere
    if (shallow)
      return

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

  const placed = $derived(placeEntries(data.entries, data.stops))

  // Who was on the trip besides me, named only to signed-in readers. Someone with no name on file is just a guest
  const withNames = $derived(new Intl.ListFormat(i18n.locale, { type: 'conjunction' })
    .format(data.members.map(member => member.name ?? t('trip.someone'))))

  // An entry only takes photos I may move, which for an editor is the ones they put up
  const pickable = $derived(data.photos.filter(photo => photo.editable))

  type DayTrip = NonNullable<typeof data.dayTrips[number]>[number]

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

  const chainOf = ({ segment, stopId, dayTripId = null }: Stretch) => data.legRows.filter(leg => leg.segment === segment && leg.stopId === stopId && leg.dayTripId === dayTripId)

  const allDayTrips = $derived(Object.values(data.dayTrips).flat().filter(dayTrip => dayTrip !== undefined))

  // A day trip sets out from its base and comes back to it, until I lay it out otherwise
  const dayTripStretch = (dayTrip: DayTrip): Stretch | null => {
    const base = data.stops.find(stop => stop.id === dayTrip.stopId)
    if (!base)
      return null

    return {
      key: `day-${dayTrip.id}`,
      segment: 'day',
      stopId: null,
      dayTripId: dayTrip.id,
      start: endOf(base),
      end: endOf(base),
      mode: dayTrip.mode ?? 'road',
    }
  }

  // Where the trip's photos were taken, which the page only has when the policy lets me lay a day out from them
  const photoPoints = $derived(data.photos.flatMap(photo => photo.exif?.lat !== undefined && photo.exif.lng !== undefined && photo.takenAt
    ? [
        { lat: photo.exif.lat, lng: photo.exif.lng, takenAt: photo.takenAt },
      ]
    : []))

  // The stretch a key names now, from the itinerary as it stands
  function stretchFor(key: string): Stretch | null {
    if (key === 'back')
      return wayHome

    if (key.startsWith('day-')) {
      const dayTrip = allDayTrips.find(each => `day-${each.id}` === key)
      return dayTrip
        ? dayTripStretch(dayTrip)
        : null
    }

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
  // Opened from the wall, the photos in the order they hang there, which runs by entry and not the stored order
  let viewingOrder = $state<number[] | null>(null)

  const photoById = $derived(new Map(data.photos.map(photo => [photo.id, photo])))
  const viewerPhotos = $derived.by(() => {
    if (viewingEntry !== null)
      return photosOf(viewingEntry)

    return viewingOrder
      ? viewingOrder.flatMap(id => photoById.get(id) ?? [])
      : data.photos
  })

  // Without scripts the thumbnail is a plain link to the large file. A click with a modifier is someone asking for a new tab, so that stays a link too
  function view(event: MouseEvent, index: number, entryId: number | null = null, order: number[] | null = null) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return

    event.preventDefault()
    viewingEntry = entryId
    viewingOrder = order
    viewing = index
  }

  // Shut, the viewer forgets the entry it was on
  $effect(() => {
    if (viewing === null) {
      viewingEntry = null
      viewingOrder = null
    }
  })

  // What a pasted link shows: my summary, or failing that the dates and the route
  const blurb = $derived(data.trip.summary ?? [
    formatDateRange(data.trip.startDate, data.trip.endDate),
    data.stops.map(stop => stop.name).join(', '),
  ].filter(Boolean).join('. '))

  // A traveller's trip says whose it is, in the tab and on the way back. Mine says nothing
  const whose = $derived(data.space && spaceName(data.space))
  const title = $derived(whose
    ? t('theirs.tripTitle', { title: data.trip.title, name: whose })
    : data.trip.title)

  const cover = $derived(data.photos.length
    ? {
        path: photoUrl(data.photos[0].id, 'large'),
        width: data.photos[0].width,
        height: data.photos[0].height,
        alt: data.photos[0].caption,
      }
    : undefined)
</script>

<svelte:head>
  <title>{title}</title>
</svelte:head>

<LinkPreview {title} description={blurb} image={cover} />

<main class="page wide">
  <p class="back"><a class="return" href={resolve('/[[space=space]]', { space: page.params.space })}>{whose
    ? t('theirs.allTrips', { name: whose })
    : t('trip.allTrips')}</a></p>

  <Postcard tag="header" tilt={false} class="trip-header">
    {#if tripOpen}
      {@const values = tripValues()}
      <form method="POST" action="?/saveTrip" class="edit form compact" use:enhance={closeOnSave(() => editingTrip = false)}>
        <label>
          {t('admin.trips.fields.title')}
          <input name="title" required value={values.title} />
        </label>
        <label>
          {t('admin.trips.fields.summary')}
          <textarea name="summary" rows="2">{values.summary ?? ''}</textarea>
        </label>
        <DateRange legend={t('form.when')} from={{
          name: 'startDate',
          label: t('admin.trips.fields.startDate'),
          value: values.startDate,
          required: true,
        }} to={{
          name: 'endDate',
          label: t('admin.trips.fields.endDate'),
          value: values.endDate,
        }} />
        <ModeChoice value={values.mode} />
        <VisibilityChoice value={values.visibility} />
        {#if failed('trip')}
          <p class="error" role="alert">{failed('trip')?.error}</p>
        {/if}
        <div class="form-actions">
          <button type="submit">{t('trip.save')}</button>
          <button type="button" onclick={() => editingTrip = false}>{t('trip.cancel')}</button>
        </div>
      </form>
    {:else}
      <h1>{data.trip.title}</h1>
      {#if data.trip.summary}
        <p class="summary">{data.trip.summary}</p>
      {/if}
      {#if data.members.length}
        <p class="with">{t('trip.with', { names: withNames })}</p>
      {/if}
      {#if data.owner}
        <button type="button" class="edit-toggle" onclick={() => editingTrip = true}>{t('trip.edit')}</button>
        <a class="edit-toggle" href="{resolve('/admin/trips/[id]', {
          id: String(data.trip.id),
        })}#members">{t('trip.whoWasThere')}</a>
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

  {#if !POSTCARDS}
    <!-- Postcards are switched off, so there's nothing to follow -->
  {:else if data.follow === 'none'}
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

  {#if pins.length || routes.length}
    <!-- Out of the page's measure to nearly the window's width, and as tall as I ask for -->
    <!-- While I edit a stretch the map stays pinned above the list, so I can work in both at once -->
    <div class="map-wrap" class:tall class:editing={draft !== null} bind:this={mapWrap}>
      <TripMap class="trip-map" stops={pins} dayTrips={routes} legs={data.legs} homes={[
        data.home ?? {
          tripId: data.trip.id,
          from: null,
          to: null,
          mode: data.trip.mode ?? undefined,
        },
      ]} homeFor={data.trip.id} {spot} onselect={jump} letPageScroll={!roams.current && draft === null} expandable={draft === null} editing={draft?.shape ?? null} onstretch={change => draft?.apply(change)} />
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

  <!-- held is a failed save coming back, where a map position typed in by hand opens the fold it's in -->
  {#snippet stopFields(values: { name?: string | null, country?: string | null, lat?: string | number | null, lng?: string | number | null, arriveOn?: string | null, departOn?: string | null, arrivedBy?: string | null, base?: boolean | string | null, stopover?: boolean | string | null, note?: string | null }, held: boolean)}
    <div class="form-row">
      <label class="grow">
        {t('admin.trips.fields.name')}
        <input name="name" required value={values.name ?? ''} />
      </label>
      <label class="grow">
        {t('admin.trips.fields.country')}
        <input name="country" value={values.country ?? ''} />
      </label>
    </div>
    <DateRange legend={t('form.when')} from={{
      name: 'arriveOn',
      label: t('admin.trips.fields.arriveOn'),
      value: values.arriveOn,
    }} to={{
      name: 'departOn',
      label: t('admin.trips.fields.departOn'),
      value: values.departOn,
    }} />
    <ModeChoice name="arrivedBy" legend={t('admin.trips.fields.arrivedBy')} value={values.arrivedBy} />
    <div class="checks">
      <label class="check">
        <input type="checkbox" name="base" checked={values.base === true || values.base === 'on'} />
        {t('admin.trips.fields.base')}
      </label>
      <label class="check">
        <input type="checkbox" name="stopover" checked={values.stopover === true || values.stopover === 'on'} />
        {t('admin.trips.fields.stopover')}
      </label>
    </div>
    <!-- The map position is the lookup's job unless it got it wrong, so it folds away with the note -->
    <More label={t('form.noteAndMap')} open={Boolean(values.note) || (held && Boolean(values.lat || values.lng))}>
      <label>
        {t('admin.trips.fields.note')}
        <textarea name="note" rows="2">{values.note ?? ''}</textarea>
      </label>
      <Where values={[values.lat, values.lng]} />
      <p class="hint">{t('trip.coordinatesHint')}</p>
    </More>
  {/snippet}

  {#snippet entryForm(values: { id?: number, date?: string | null, title?: string | null, stopId?: number | string | null, body?: string | null, photoIds?: number[] | null })}
    <div class="form-row">
      <label>
        {t('admin.trips.fields.date')}
        <input name="date" type="date" required value={values.date ?? data.trip.startDate} />
      </label>
      <label class="grow">
        {t('admin.trips.fields.stop')}
        <select name="stopId">
          <option value="" selected={!values.stopId}>{t('trip.byDate')}</option>
          {#each data.stops as stop (stop.id)}
            <option value={stop.id} selected={String(stop.id) === String(values.stopId)}>{stop.name}</option>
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
    {#if pickable.length}
      <PhotoPicker photos={pickable} entryId={values.id} chosen={values.photoIds ?? undefined} />
    {/if}
  {/snippet}

  <!-- One stretch of travel as a route ladder, the places in order with a leg between each pair -->
  {#snippet stretchPanel(stretch: Stretch)}
    {#if draft && draft.stretch.key === stretch.key}
      <StretchLadder {draft} photos={stretch.segment === 'day'
        ? { date: allDayTrips.find(each => each.id === stretch.dayTripId)?.date ?? null, points: photoPoints }
        : undefined} />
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

  {#snippet dayTripNote(dayTrip: DayTrip)}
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
      {#if data.contributes && dayTripStretch(dayTrip)}
        {@const stretch = dayTripStretch(dayTrip)!}
        <div class="tools" class:held={openStretch === stretch.key}>
          {@render stretchToggle(stretch, t('trip.dayTripRoute'), true)}
        </div>
        {#if openStretch === stretch.key}
          {@render stretchPanel(stretch)}
        {/if}
      {/if}
    </div>
  {/snippet}

  {#snippet entryCards(entries: typeof data.entries, dayTrips: DayTrip[] = [])}
    {@const timeline = interleave(entries, dayTrips)}
    {#if timeline.length}
      <div class="entries">
        {#each timeline as item (item.kind === 'entry'
          ? `entry-${item.entry.id}`
          : `day-trip-${item.dayTrip.id}`)}
          {#if item.kind === 'dayTrip'}
            {@render dayTripNote(item.dayTrip)}
          {:else}
          {@const entry = item.entry}
          {@const mark = dateMark(entry.id)}
          {@const scope = `entry-${entry.id}`}
          {#if entryOpen(entry.id)}
            <form method="POST" action="?/updateEntry" class="edit form compact" use:enhance={closeOnSave(() => editingEntry = null)}>
              <input type="hidden" name="id" value={entry.id} />
              {@render entryForm({
                ...entry,
                ...failed(scope),
              })}
              {#if failed(scope)}
                <p class="error" role="alert">{failed(scope)?.error}</p>
              {/if}
              <div class="form-actions">
                <button type="submit">{t('trip.save')}</button>
                <button type="button" onclick={() => editingEntry = null}>{t('trip.cancel')}</button>
                <button type="submit" formaction="?/deleteEntry" class="danger" onclick={guardDelete(t('trip.confirmDeleteEntry'))}>{t('trip.deleteEntry')}</button>
              </div>
            </form>
          {:else}
          <!-- A print from the wall dropped on the card goes onto this entry, after its others -->
          <Postcard {@attach dropZone({
            group: 'trip-photos',
            disabled: !data.contributes,
            ondrop: id => gallery?.placeOnEntry(id, entry.id),
          })}>
            {#if entry.editable}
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
              <!-- eslint-disable-next-line svelte/no-at-html-tags -- markdown rendered in the load, raw only when it's the owner's -->
              {@html entry.html}
            </div>
            {#if entry.by}
              <p class="by">{t('trip.addedBy', { name: entry.by.name ?? t('trip.someone') })}</p>
            {/if}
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
          {/if}
        {/each}
      </div>
    {/if}
  {/snippet}

  {#snippet addEntry(stopId: number | null, date: string, label: string)}
    {#if newEntryAt?.stopId === stopId}
      <form method="POST" action="?/addEntry" class="edit adding form compact" use:enhance={closeOnSave(() => addingEntry = null)}>
        {@render entryForm(failed('newEntry') ?? { stopId, date })}
        {#if failed('newEntry')}
          <p class="error" role="alert">{failed('newEntry')?.error}</p>
        {/if}
        <div class="form-actions">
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
      <form method="POST" action="?/addPhotos" enctype="multipart/form-data" class="edit adding form compact" use:enhance={upload(stopId)}>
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
        <MetadataChoice value={failed('newPhotos')?.metadata} />
        {#if failed('newPhotos')}
          <p class="error" role="alert">{failed('newPhotos')?.error}</p>
        {/if}
        {#if uploaded?.stopId === stopId && uploaded.failures.length}
          <ul class="error" role="alert">
            {#each uploaded.failures as failure, at (at)}
              <li>{failure.name}: {failure.error}</li>
            {/each}
          </ul>
        {/if}
        <div class="form-actions">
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
            <li id="stop-{stop.id}" class:lit={lit === stop.id} class:stopover={stop.stopover}>
              <span class="tip" class:clickable={onMap} data-tip={index} aria-hidden="true" {@attach onMap && pressed(() => locate(stop))}>
                <PushPin kind={stop.base || stop.stopover
                  ? 'minor'
                  : 'main'} text={String(numbers.get(stop.id) ?? '')} tilt={tiltFor(index)} color={look.color} />
              </span>

              {#if stopOpen(stop.id)}
                <form method="POST" action="?/updateStop" class="edit form compact" use:enhance={closeOnSave(() => editingStop = null)}>
                  <input type="hidden" name="id" value={stop.id} />
                  {@render stopFields(failed(scope) ?? stop, Boolean(failed(scope)))}
                  {#if failed(scope)}
                    <p class="error" role="alert">{failed(scope)?.error}</p>
                  {/if}
                  <div class="form-actions">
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
                    {#if data.contributes}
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
                  {:else if stop.stopover}
                    <p class="base-note">{t('trip.stopover')}</p>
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
                  <!-- Undated day trips have no day to sit at among the entries, so they stay up here -->
                  {#each (data.dayTrips[stop.id] ?? []).filter(dayTrip => !dayTrip.date) as dayTrip (dayTrip.id)}
                    {@render dayTripNote(dayTrip)}
                  {/each}
                </div>
              {/if}

              {#if data.contributes && openStretch === stretchInto(index).key}
                {@render stretchPanel(stretchInto(index))}
              {/if}

              {@render entryCards(placed.byStop.get(stop.id) ?? [], data.dayTrips[stop.id] ?? [])}
              {#if data.contributes}
                {@render addEntry(stop.id, stop.arriveOn ?? data.trip.startDate, t('trip.addEntryHere'))}
                {@render addPhotos(stop.id)}
              {/if}
            </li>
          {/each}
        </ol>
      </div>
    {:else if !data.entries.length && data.contributes}
      <Empty glyph="pin" text={t('trip.noStops')}>{t('trip.noStopsAdd')}</Empty>
    {:else if !data.entries.length}
      <Empty glyph="pin" text={t('trip.noStops')} />
    {/if}

    {#if placed.loose.length}
      <div class="aside">
        <h3>{t('trip.alongTheWay')}</h3>
        {@render entryCards(placed.loose)}
      </div>
    {/if}

    {#if data.contributes}
      <div class="adds">
        {#if newStopOpen}
          <form method="POST" action="?/addStop" class="edit adding form compact" use:enhance={closeOnSave(() => addingStop = false)}>
            {@render stopFields(failed('newStop') ?? {}, true)}
            {#if failed('newStop')}
              <p class="error" role="alert">{failed('newStop')?.error}</p>
            {/if}
            <div class="form-actions">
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

  {#if data.photos.length}
    <TripGallery bind:this={gallery} photos={data.photos} entries={data.entries} owner={data.contributes} color={look.color} onview={(event, index, order) => view(event, index, null, order)} />

    <PhotoViewer photos={viewerPhotos} bind:index={viewing} owner={data.contributes} stops={data.stops} entries={data.entries} />
  {/if}
</main>

<style lang="scss">
  @use 'styles/type';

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
    @include type.lede;
  }

  // Who else was there, and on an entry whose it is when it isn't mine
  .with,
  .by {
    @include type.label;
  }

  .by {
    margin: 0.75rem 0 0;
  }

  .follow {
    margin: 1.25rem 0 0;

    @include type.control;
  }

  // The map and the gallery run nearly the window's width and everything else keeps the page's measure. The dialog is
  // the photo viewer, which sizes itself
  main.page.wide {
    // The site's red, held here before the itinerary turns --stamp into the trip's ink
    --error: var(--stamp);

    max-width: none;

    // The prints lean out past the page's edge, which on a phone is the screen's. Clipped and not hidden, which would
    // make this the box the pinned map sticks to
    overflow-x: clip;

    > :global(:not(.map-wrap, .gallery, dialog)) {
      max-width: 60rem;
      margin-inline: auto;
    }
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
      // At once, so the stretch is framed for the size the map ends up at
      transition: none;
    }

    .map-toggle {
      display: none;
    }
  }

  // Opened over the whole screen, the map goes over the header too
  .map-wrap:has(:global(.map.expanded)) {
    z-index: 40;
  }

  @media (max-width: 47.99rem) {
    // Leaves the list under it enough of the screen to work in
    .map-wrap.editing :global(.map.trip-map) {
      min-height: 0;
      height: max(12rem, 34svh);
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

    // The way out sits beside the name, so it doesn't cost the list a line
    @media (max-width: 47.99rem) {
      .route-leg {
        flex: 1;
      }

      .hint {
        flex-basis: 100%;
        order: 1;
      }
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

    @include type.control-small;

    // The button in the map's corner opens it over the whole screen instead
    @media (max-width: 47.99rem) {
      display: none;
    }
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

      @include type.eyebrow;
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
    @include type.hint;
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
    margin: 0 0 1rem;

    // Mine from the foot of a stop or the list, with a little air above
    &.adding {
      margin-top: 1rem;
    }
  }

  .checks {
    display: grid;
    gap: 0.35rem;
  }

  .edit .check {
    display: flex;
    gap: 0.5rem;
    align-items: baseline;
    color: var(--ink-soft);

    @include type.control-small;
    line-height: 1.35;

    input {
      flex: none;
      translate: 0 0.1rem;
    }
  }

  .error {
    margin: 0;
    border-color: var(--error);
    color: var(--error);
  }

  // In the itinerary --stamp is the trip's ink, so the red comes from the page instead
  .danger {
    border-color: var(--error);
    color: var(--error);
  }

  .uploaded {
    margin-inline-start: 0.5rem;

    @include type.hint;
  }

  .edit-toggle {
    padding: 0.15rem 0.5rem;
    border: 1px dashed var(--line);
    border-radius: 4px;
    background: none;
    color: var(--ink-soft);

    @include type.control-small;

    cursor: pointer;

    // More to hit than there is to see
    @media (pointer: coarse) {
      position: relative;

      &::after {
        content: '';
        position: absolute;
        inset: -0.5rem -0.15rem;
      }
    }
  }

  a.edit-toggle {
    margin-inline-start: 0.35rem;
    text-decoration: none;
  }

  .entry-edit {
    float: inline-end;
  }

  // A few hours on the way: the stay's own lines, smaller, so it reads as part of the drive
  .stopover h3 {
    font-size: 1rem;
  }

  .base-note {
    @include type.hint;
  }

  .here {
    @include type.eyebrow;
    color: var(--stamp);
  }

  .day-trip {
    margin: 0.6rem 0 0;
    padding-left: 0.75rem;
    border-left: 2px dotted var(--sepia);

    // A step under the stop's own name
    h4 {
      margin: 0 0 0.15rem;
      font-size: 1rem;
    }

    .tools {
      margin-top: 0.3rem;
    }
  }

  .pins {
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem 0.6rem;
    margin: 0;
    color: var(--sepia);

    @include type.body-small;

    li {
      display: flex;
      gap: 0.3rem;
      align-items: center;
    }
  }

  .when {
    color: var(--sepia);

    @include type.body-small;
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
</style>
