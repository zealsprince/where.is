<script lang="ts">
  import type { SubmitFunction } from '$app/forms'
  import type { Attachment } from 'svelte/attachments'
  import type { Marker, Pin } from '#lib/map/bounds.ts'
  import type { PinTarget } from '#lib/map/pins.ts'
  import type { PageProps } from './$types'
  import { enhance } from '$app/forms'
  import { resolve } from '$app/paths'
  import Flag from '#lib/components/Flag.svelte'
  import LinkPreview from '#lib/components/LinkPreview.svelte'
  import PhotoViewer from '#lib/components/PhotoViewer.svelte'
  import ModeGlyph from '#lib/components/postal/ModeGlyph.svelte'
  import Postcard from '#lib/components/Postcard.svelte'
  import PushPin from '#lib/components/PushPin.svelte'
  import Stamp from '#lib/components/Stamp.svelte'
  import TripMap from '#lib/components/TripMap.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { placeEntries } from '#lib/itinerary.ts'
  import { dateMark, MODES, tripLook } from '#lib/look.ts'
  import { dayTripRoutes, stopNumbers } from '#lib/map/bounds.ts'
  import { tiltFor } from '#lib/map/pins.ts'
  import { strung } from '#lib/map/strung.ts'
  import { buildThreads } from '#lib/map/threads.ts'
  import { photosByEntry, photoUrl, PILE, scatter, thumbSize } from '#lib/photos.ts'

  const { data, form }: PageProps = $props()
  const { t, formatDate, formatDateRange, formatRelative } = useI18n()

  // Editing in place, mine alone: the header, or one stop or entry at a time
  let editingTrip = $state(false)
  let editingStop = $state<number | null>(null)
  let addingStop = $state(false)
  let editingEntry = $state<number | null>(null)
  // A new entry starts at the stop I asked from, or at none when I asked from the foot of the list
  let addingEntry = $state<{ stopId: number | null } | null>(null)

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

  const placed = $derived(placeEntries(data.entries, data.stops))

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
  })), []))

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
  <p class="back"><a href={resolve('/')}>{t('trip.allTrips')}</a></p>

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
        : []} homeFor={data.trip.id} {spot} onselect={jump} />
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
                {@const pile = scatter(entry.id, pictures.length)}
                <!-- A few of the photos dropped on the card, the rest one click away in the viewer -->
                <div class="prints" style:--shift="{pile.shift}rem">
                  {#each pile.prints as print, index (pictures[index].id)}
                    {@const picture = pictures[index]}
                    <a
                      class="entry-photo"
                      href={photoUrl(picture.id, 'large')}
                      onclick={event => view(event, picture.index)}
                      style:translate="{print.x}rem {print.y}rem"
                      style:rotate="{print.rotate}deg"
                      style:--depth={PILE - index}
                    >
                      <img src={photoUrl(picture.id, 'thumb')} alt={picture.caption ?? ''} loading="lazy" />
                      {#if index === 0 && pictures.length > PILE}
                        <span class="more">+{pictures.length - PILE}</span>
                      {/if}
                    </a>
                  {/each}
                </div>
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
    <section>
      <h2>{t('trip.photos')}</h2>
      <div class="photos">
        {#each data.photos as photo, index (photo.id)}
          {@const size = thumbSize(photo)}
          <figure title={photo.stopName ?? undefined}>
            <a href={photoUrl(photo.id, 'large')} onclick={event => view(event, index)}>
              <img src={photoUrl(photo.id, 'thumb')} alt={photo.caption ?? ''} loading="lazy" width={size.width} height={size.height} />
            </a>
            {#if photo.caption}
              <figcaption>{photo.caption}</figcaption>
            {/if}
          </figure>
        {/each}
      </div>
    </section>

    <PhotoViewer photos={data.photos} bind:index={viewing} />
  {/if}
</main>

<style lang="scss">
  .back {
    margin: 0.5rem 0 1.25rem;
    font-family: var(--font-type);
    font-size: 0.95rem;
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

  // The map runs nearly the window's width and everything else keeps the page's measure. The dialog is the photo viewer,
  // which sizes itself
  main.page.wide {
    // The site's red, held here before the itinerary turns --stamp into the trip's ink
    --error: var(--stamp);

    max-width: none;

    > :global(:not(.map-wrap, dialog)) {
      max-width: 60rem;
      margin-inline: auto;
    }
  }

  // Short of the window's edges, so there's always a strip beside the map to scroll the page by. The map takes the wheel
  // and the drag for itself
  .map-wrap {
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

  // The prints share one spot on the card's right half and scatter() pushes each off it, so the pile is as tall as one
  // print and the ones underneath show a corner
  .prints {
    display: grid;
    width: min(100%, 11rem);
    margin: 0.5rem auto 1.25rem;
    translate: var(--shift) 0;
  }

  .entry-photo {
    position: relative;
    z-index: var(--depth);
    display: block;
    grid-area: 1 / 1;
    padding: 0.35rem 0.35rem 1.1rem;
    background: var(--paper-light);
    box-shadow: var(--shadow);

    // One under the others comes up to be looked at
    &:hover,
    &:focus-visible {
      z-index: 10;
    }

    img {
      display: block;
      width: 100%;
      height: auto;
      aspect-ratio: 4 / 3;
      object-fit: cover;
    }
  }

  .more {
    position: absolute;
    right: 0.4rem;
    bottom: 0.15rem;
    font-family: var(--font-type);
    font-size: 0.75rem;
    color: var(--ink-soft);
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
  }

  figure {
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
</style>
