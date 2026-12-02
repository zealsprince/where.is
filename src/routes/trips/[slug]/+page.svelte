<script lang="ts">
  import type { SubmitFunction } from '$app/forms'
  import type { Marker, Pin } from '#lib/map/bounds.ts'
  import type { PinTarget } from '#lib/map/pins.ts'
  import type { PageProps } from './$types'
  import { enhance } from '$app/forms'
  import { resolve } from '$app/paths'
  import Flag from '#lib/components/Flag.svelte'
  import LinkPreview from '#lib/components/LinkPreview.svelte'
  import PhotoViewer from '#lib/components/PhotoViewer.svelte'
  import Postcard from '#lib/components/Postcard.svelte'
  import Stamp from '#lib/components/Stamp.svelte'
  import TripMap from '#lib/components/TripMap.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { dateMark, MODES, tripLook } from '#lib/look.ts'
  import { dayTripRoutes, stopNumbers } from '#lib/map/bounds.ts'
  import { photosByEntry, photoUrl, thumbSize } from '#lib/photos.ts'

  const { data, form }: PageProps = $props()
  const { t, formatDate, formatDateRange, formatRelative } = useI18n()

  // Editing in place, mine alone: the header, or one entry at a time
  let editingTrip = $state(false)
  let editingEntry = $state<number | null>(null)
  let addingEntry = $state(false)

  // A save that went through closes its form, one that didn't keeps it open with the error under it
  const closeOnSave = (close: () => void): SubmitFunction => () => async ({ result, update }) => {
    await update({ reset: false })
    if (result.type === 'success')
      close()
  }

  function guardDelete(event: MouseEvent) {
    // eslint-disable-next-line no-alert -- a native prompt is enough to guard one entry
    if (!confirm(t('trip.confirmDeleteEntry')))
      event.preventDefault()
  }

  const failed = (scope: string) => form?.scope === scope && 'error' in form
    ? form
    : null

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

  // A stop's pin and its day trip pins lead to that stop in the list, the check-in star to the check-ins
  function jump({ kind, id }: PinTarget) {
    lit = kind === 'now'
      ? undefined
      : id

    document.getElementById(kind === 'now'
      ? 'check-ins'
      : `stop-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  const routes = $derived(dayTripRoutes(data.dayTrips))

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
    <div class="map-wrap">
      <TripMap stops={pins} {markers} dayTrips={routes} legs={data.legs} homes={data.home
        ? [data.home]
        : []} homeFor={data.trip.id} onselect={jump} />
    </div>
  {/if}

  <section>
    <h2>{t('trip.stops')}</h2>
    {#if data.stops.length}
      <!-- The pin numbers and the here-now mark are drawn in the stamp red, so in here that's the trip's ink -->
      <ol class="itinerary plain-list" style:--stamp={look.color}>
        {#each data.stops as stop (stop.id)}
          <li id="stop-{stop.id}" class:lit={lit === stop.id}>
            <span class="pin-number large" class:base={stop.base} aria-hidden="true">{numbers.get(stop.id) ?? ''}</span>
            <div>
              <h3>{stop.name}{#if stop.country}, {stop.country}<Flag country={stop.country} />{/if}</h3>
              {#if stop.base}
                <p class="base-note">{t('trip.base')}</p>
              {/if}
              {#if stop.id === data.hereId}
                <p class="here">{t('trip.here')}</p>
              {/if}
              {#if stop.arriveOn || stop.departOn}
                <p class="when">{formatDateRange(stop.arriveOn, stop.departOn)}</p>
              {/if}
              {#if stop.note}
                <p>{stop.note}</p>
              {/if}
              {#each data.dayTrips[stop.id] ?? [] as dayTrip (dayTrip.id)}
                <div class="day-trip">
                  <h4>{dayTrip.title}{#if dayTrip.date}, <time class="when" datetime={dayTrip.date}>{formatDate(dayTrip.date)}</time>{/if}</h4>
                  {#if dayTrip.note}
                    <p>{dayTrip.note}</p>
                  {/if}
                  {#if dayTrip.pins.length}
                    <ol class="pins plain-list">
                      {#each dayTrip.pins as pin, index (pin.id)}
                        <li><span class="pin-number small" aria-hidden="true">{pin.label}</span>{pin.name}{#if index < dayTrip.pins.length - 1},{/if}</li>
                      {/each}
                    </ol>
                  {/if}
                </div>
              {/each}
            </div>
          </li>
        {/each}
      </ol>
    {:else}
      <p>{t('trip.noStops')}</p>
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

  {#snippet entryForm(values: { id?: number, date?: string | null, title?: string | null, body?: string | null })}
    <label>
      {t('admin.trips.fields.date')}
      <input name="date" type="date" required value={values.date ?? data.trip.startDate} />
    </label>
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

  {#if data.entries.length || data.owner}
    <section>
      <h2>{t('trip.journal')}</h2>
      {#if data.owner}
        {#if addingEntry}
          <form method="POST" action="?/addEntry" class="edit" use:enhance={closeOnSave(() => addingEntry = false)}>
            {@render entryForm({})}
            {#if failed('newEntry')}
              <p class="error">{failed('newEntry')?.error}</p>
            {/if}
            <div class="actions">
              <button type="submit">{t('trip.save')}</button>
              <button type="button" onclick={() => addingEntry = false}>{t('trip.cancel')}</button>
            </div>
          </form>
        {:else}
          <button type="button" class="edit-toggle" onclick={() => addingEntry = true}>{t('trip.addEntry')}</button>
        {/if}
      {/if}
      <div class="entries">
        {#each data.entries as entry (entry.id)}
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
                <button type="submit" formaction="?/deleteEntry" class="danger" onclick={guardDelete}>{t('trip.deleteEntry')}</button>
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
            {#if entry.stopName}
              <p class="when">{entry.stopName}</p>
            {/if}
            <div class="body">
              <!-- eslint-disable-next-line svelte/no-at-html-tags -- owner-authored markdown rendered in the load -->
              {@html entry.html}
            </div>
            {#snippet address()}
              {@const pictures = photosOf(entry.id)}
              {#if pictures.length}
                <!-- The first photo as a print on the card, the rest one click away in the viewer -->
                <a class="entry-photo" href={photoUrl(pictures[0].id, 'large')} onclick={event => view(event, pictures[0].index)}>
                  <img src={photoUrl(pictures[0].id, 'thumb')} alt={pictures[0].caption ?? ''} loading="lazy" />
                  {#if pictures.length > 1}
                    <span class="more">+{pictures.length - 1}</span>
                  {/if}
                </a>
              {/if}
              <Stamp tone="sepia" size="small" tilt={4} postmark={mark.postmark} edge={mark.edge}>
                <time datetime={entry.date}>{formatDate(entry.date)}</time>
              </Stamp>
            {/snippet}
          </Postcard>
          {/if}
        {/each}
      </div>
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

  .map-wrap {
    margin: 2rem 0 0;
  }

  .itinerary {
    display: grid;
    gap: 1.25rem;

    > li {
      display: grid;
      grid-template-columns: 2rem minmax(0, 1fr);
      gap: 0.75rem;
      border-radius: var(--radius);
      outline: 3px solid transparent;
      outline-offset: 6px;
      transition: outline-color 400ms ease-out;
    }

    // What a pin on the map pointed at
    > .lit {
      outline-color: var(--gold);
    }

    h3 {
      margin: 0.1rem 0 0.2rem;
    }

    p {
      margin: 0 0 0.25rem;
    }
  }

  // Editing in place: plain forms on the same paper, and quiet buttons that only I ever see
  .edit {
    display: grid;
    gap: 0.6rem;
    margin: 0 0 1rem;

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
  }

  .actions {
    display: flex;
    gap: 0.5rem;
  }

  .error {
    margin: 0;
    color: var(--stamp);
  }

  .danger {
    margin-inline-start: auto;
    color: var(--stamp);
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

  // A print pinned to the card's right half, slightly askew like a photo slipped under a clip
  .entry-photo {
    position: relative;
    display: block;
    width: min(100%, 11rem);
    margin: 0 auto 0.75rem;
    padding: 0.35rem 0.35rem 1.1rem;
    background: var(--paper-light);
    box-shadow: var(--shadow);
    rotate: -2deg;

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
