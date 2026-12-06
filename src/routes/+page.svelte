<script lang="ts">
  import type { ResolvedPathname } from '$app/types'
  import type { Attachment } from 'svelte/attachments'
  import type { Marker, Pin } from '#lib/map/bounds.ts'
  import type { PinTarget } from '#lib/map/pins.ts'
  import type { TripHome } from '#lib/map/threads.ts'
  import type { PageProps } from './$types'
  import { deserialize, enhance } from '$app/forms'
  import { goto, invalidateAll } from '$app/navigation'
  import { resolve } from '$app/paths'
  import { page } from '$app/state'
  import { onMount, tick } from 'svelte'
  import { MediaQuery, SvelteSet } from 'svelte/reactivity'
  import Flag from '#lib/components/Flag.svelte'
  import LinkPreview from '#lib/components/LinkPreview.svelte'
  import Passport from '#lib/components/Passport.svelte'
  import ModeGlyph from '#lib/components/postal/ModeGlyph.svelte'
  import Prints from '#lib/components/Prints.svelte'
  import Stamp from '#lib/components/Stamp.svelte'
  import TripMap from '#lib/components/TripMap.svelte'
  import TripStamp from '#lib/components/TripStamp.svelte'
  import { countryParams, filtering, filterOptions, matches, readFilter, tripParams, withFilter, withoutFilters } from '#lib/filters.ts'
  import { useI18n } from '#lib/i18n/context.ts'
  import { PHASES } from '#lib/itinerary.ts'
  import { tripLook } from '#lib/look.ts'
  import { stopNumbers } from '#lib/map/bounds.ts'
  import { tripStrengths, withHidden } from '#lib/map/emphasis.ts'
  import { stayDays } from '#lib/map/trace.ts'
  import { countryTally } from '#lib/passport.ts'
  import { similarTrips } from '#lib/similar.ts'

  const { data, form }: PageProps = $props()
  const { t, formatDate, formatDateRange, formatRelative } = useI18n()

  const trips = $derived(data.trips.map(trip => ({
    ...trip,
    look: tripLook(trip),
  })))

  // ── Filters ──

  // The list shows the trips that match. The map keeps every trip and hides the rest, so filtering never rebuilds it
  const filter = $derived(readFilter(page.url.searchParams))
  const options = $derived(filterOptions(trips))
  const shown = $derived(trips.filter(trip => matches(trip, filter)))

  const hrefFor = (params: { toString: () => string }) => {
    const query = params.toString()
    return resolve(query
      ? `/?${query}`
      : '/')
  }

  // Where a passport stamp leads: every trip that stopped in that country
  const countryHref = (country: string) => hrefFor(countryParams(country))

  // The filter dropdowns close on a pick, a click anywhere else or Escape, and opening one closes the others
  const dropdowns: Attachment<HTMLElement> = (node) => {
    const close = (except?: Element) => {
      for (const open of node.querySelectorAll('details[open]')) {
        if (open !== except)
          open.removeAttribute('open')
      }
    }
    const outside = (event: PointerEvent) => {
      if (!node.contains(event.target as Node))
        close()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape')
        close()
    }
    const toggled = (event: Event) => {
      const details = event.target as HTMLDetailsElement
      if (details.open)
        close(details)
    }
    const picked = (event: MouseEvent) => {
      if ((event.target as Element).closest('.menu a'))
        close()
    }

    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    node.addEventListener('toggle', toggled, true)
    node.addEventListener('click', picked)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
      node.removeEventListener('toggle', toggled, true)
      node.removeEventListener('click', picked)
    }
  }

  const groups = $derived(PHASES
    .map(phase => ({
      phase,
      trips: shown.filter(trip => trip.phase === phase),
    }))
    .filter(group => group.trips.length))

  // Every stop with coordinates, in its trip's ink and with the way I got there. Numbered over all the trip's stops, the
  // way the panel's list numbers them
  const pins = $derived(trips.flatMap((trip) => {
    const numbers = stopNumbers(trip.stops)
    const stays = stayDays(trip.stops, trip.endDate)

    return trip.stops.flatMap(({ id, name, lat, lng, position, arrivedBy, base }, index): Pin[] =>
      lat !== null && lng !== null
        ? [
            {
              id,
              tripId: trip.id,
              name,
              lat,
              lng,
              position,
              color: trip.look.color,
              mode: arrivedBy ?? trip.mode ?? undefined,
              base,
              number: numbers.get(id),
              days: stays[index],
            },
          ]
        : [])
  }))

  // The stop the picked trip is passing as it plays out on the map
  let passing = $state<number | null>(null)

  // Empty for a visitor, who isn't told where home is. Only the card I'm pointing at draws its legs
  const homes = $derived(trips.map((trip): TripHome => ({
    tripId: trip.id,
    from: trip.homes.from,
    to: trip.homes.to,
    mode: trip.mode ?? undefined,
  })))

  const where = $derived(data.whereabouts)

  const HOME = '⌂'

  // The gold pin is where I am: the check-in while it still says so, home when I'm there and it's on file
  const markers = $derived.by((): Marker[] => {
    if (where?.seen && where.seen.lat !== null && where.seen.lng !== null) {
      return [
        { lat: where.seen.lat, lng: where.seen.lng, label: where.seen.place ?? '' },
      ]
    }

    if (where?.home && where.home.lat !== null && where.home.lng !== null) {
      return [
        {
          lat: where.home.lat,
          lng: where.home.lng,
          label: where.home.name,
          glyph: HOME,
          title: t('map.home'),
        },
      ]
    }

    return []
  })

  const inkOf = (slug: string) => trips.find(trip => trip.slug === slug)?.look.color

  // ── The sidebar ──

  // The trip in the address is the one the sidebar opens on, so a trip is a link like any other and works without scripts
  // Opening a trip keeps the filters, so the way back lands on the same list
  const tripHref = (slug: string) => hrefFor(tripParams(page.url.searchParams, slug))
  const selected = $derived(trips.find(trip => trip.slug === page.url.searchParams.get('trip')) ?? null)

  // Other trips through the picked one's places, under its preview
  const similar = $derived(selected
    ? similarTrips(selected, trips)
    : [])

  // Beside the map from 48rem up, under it on anything narrower, where there's nothing to fold
  const wide = new MediaQuery('min-width: 48rem')
  let open = $state(true)
  let drawer = $state<HTMLElement>()
  let body = $state<HTMLElement>()

  // The cards on screen bring their trips forward on the map and the rest step back the further down the list they
  // are. A card I point at or tab to has the map to itself until I leave it
  const onScreen = new SvelteSet<number>()
  let hovered = $state<number | null>(null)
  let watcher = $state.raw<IntersectionObserver>()
  // On a narrow screen the map stays pinned under the header while the list scrolls up beneath it
  let chart = $state<HTMLElement>()
  let chartHeight = $state(0)

  $effect(() => {
    // The drawer scrolls on its own when it's wide, the whole page does when it isn't
    const root = wide.current
      ? body
      : null
    if (root === undefined)
      return

    // A card that's slid under the pinned map isn't one I can see, so on a narrow screen only what's below it counts.
    // With a trip open the map isn't pinned
    const pinned = !wide.current && !selected && chart
      ? Number.parseFloat(getComputedStyle(chart).top) + chartHeight
      : 0

    const next = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        const id = Number((target as HTMLElement).dataset.trip)
        if (isIntersecting)
          onScreen.add(id)
        else
          onScreen.delete(id)
      }
    }, { root, rootMargin: `-${pinned || 0}px 0px 0px 0px`, threshold: 0.5 })
    watcher = next

    return () => {
      next.disconnect()
      onScreen.clear()
    }
  })

  function watched(id: number): Attachment<HTMLElement> {
    return (node) => {
      const observer = watcher
      if (!observer)
        return

      node.dataset.trip = String(id)
      observer.observe(node)
      return () => {
        observer.unobserve(node)
        onScreen.delete(id)
      }
    }
  }

  // On a phone no trip card is in view at the top of the page or down past the list, and with none every trip would
  // show in full. There the cards I last scrolled past keep the map, or before any, the first card in the list, the way
  // the top of the sidebar does on a wide screen
  let lastSeen = $state<number[]>([])

  $effect(() => {
    if (onScreen.size)
      lastSeen = [...onScreen]
  })

  const inView = $derived.by(() => {
    if (onScreen.size || wide.current || !groups.length)
      return [...onScreen]

    const kept = lastSeen.filter(id => shown.some(trip => trip.id === id))
    return kept.length
      ? kept
      : [groups[0].trips[0].id]
  })

  const emphasis = $derived(withHidden(tripStrengths({
    order: shown.map(trip => trip.id),
    hover: hovered,
    inView,
  }), trips.filter(trip => !shown.includes(trip)).map(trip => trip.id)))
  let drawerWidth = $state(0)
  // The card a pin pointed at, lit up for a moment
  let lit = $state<string>()
  // Where the map should go and look, a new object for every ask
  let spot = $state.raw<{ lat: number, lng: number }>()
  let hydrated = $state(false)

  onMount(() => {
    hydrated = true
  })

  function look({ lat, lng }: { lat: number | null, lng: number | null }) {
    if (lat === null || lng === null)
      return

    // The map is beside the list or pinned above it, so it's already in view
    spot = { lat, lng }
  }

  const reserveLeft = $derived(wide.current && open
    ? drawerWidth
    : 0)

  // ── My passport ──

  const stamps = $derived(countryTally(trips.map(trip => ({
    startDate: trip.startDate,
    countries: trip.stops.map(stop => stop.country),
  }))))
  const countries = $derived(stamps.length)

  const passportFields = $derived([
    {
      label: t('passport.name'),
      value: t('home.traveller'),
      wide: true,
    },
    ...data.home
      ? [
          {
            label: t('map.home'),
            value: [data.home.name, data.home.country].filter(Boolean).join(', '),
            country: data.home.country,
            wide: true,
          },
        ]
      : [],
    {
      label: t('passport.trips'),
      value: String(trips.length),
    },
    {
      label: t('passport.countries'),
      value: String(countries),
    },
  ])

  // With room beside the sidebar it lies tucked under the bottom edge of the map and slides out under the pointer.
  // Without, it's the last thing in the list. Either way it steps aside while a trip is open
  const roomy = new MediaQuery('min-width: 80rem')
  // How much of it shows while tucked, which the map keeps its pins clear of. Matches --peek in the styles
  const PEEK = 56
  let pinned = $state(false)

  const reserveBottom = $derived(roomy.current && !selected
    ? PEEK
    : 0)

  // A new trip starts at its top, wherever the list was scrolled to
  $effect(() => {
    void selected?.id
    body?.scrollTo({ top: 0 })
  })

  // The links in the sidebar say the same with data-sveltekit-reset: the map and the scroll stay where they are
  async function show(href: ResolvedPathname) {
    open = true
    await goto(href, { reset: false })

    // Under the map the sidebar may be off screen, so bring it up
    if (!wide.current)
      drawer?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  // A pin for a stop or a day trip opens its trip. A someday pin and the check-in point at their card in the list
  async function pick(target: PinTarget) {
    if (target.tripId !== undefined) {
      const trip = trips.find(({ id }) => id === target.tripId)
      if (trip)
        await show(tripHref(trip.slug))
      return
    }

    await show(resolve('/'))
    await point(target.kind === 'someday'
      ? `place-${target.id}`
      : 'last-seen')
  }

  // Someday stays folded to its heading until a reader opens it, so it never pushes the trips down
  let allSomeday = $state(false)

  // Lights a card in the list up and brings it into view. A place in a folded Someday opens it up first
  async function point(card: string) {
    lit = card
    if (card.startsWith('place-'))
      allSomeday = true
    await tick()
    document.getElementById(card)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  // ── A right click on the map, mine alone ──

  const owner = $derived(data.user?.role === 'owner')
  let menu = $state<{ lat: number, lng: number, x: number, y: number } | null>(null)
  let menuNote = $state<string | null>(null)
  let menuBusy = $state(false)

  function openMenu(at: { lat: number, lng: number, x: number, y: number }) {
    menu = at
    menuNote = null
  }

  // Posts to an admin page's form action the way its own form would, and reads back what the action said
  async function act(path: '/admin/pings' | '/admin/someday', values: Record<string, string>) {
    const body = new FormData()
    for (const [name, value] of Object.entries(values))
      body.set(name, value)

    const response = await fetch(`${resolve(path)}?/create`, {
      method: 'POST',
      body,
      headers: { 'x-sveltekit-action': 'true' },
    })
    return deserialize(await response.text())
  }

  // A check-in during a trip belongs to it, as on the admin page
  const underway = $derived(trips.find(trip => trip.phase === 'now'))

  // The name of the place comes off the map on the server, the way a check-in from my phone gets one. A check-in
  // keeps to two decimals, about a kilometre, like the ones the admin page makes
  async function fromMenu(kind: 'checkIn' | 'someday') {
    if (!menu)
      return

    const { lat, lng } = menu
    menuBusy = true
    const result = kind === 'checkIn'
      ? await act('/admin/pings', {
          place: '',
          lat: lat.toFixed(2),
          lng: lng.toFixed(2),
          visibility: 'guests',
          tripId: String(underway?.id ?? ''),
        })
      : await act('/admin/someday', {
          name: '',
          lat: lat.toFixed(4),
          lng: lng.toFixed(4),
          visibility: 'public',
        })
    menuBusy = false

    if (result.type === 'success') {
      menuNote = t(kind === 'checkIn'
        ? 'home.menu.checkedIn'
        : 'home.menu.added')
      await invalidateAll()
    }
    else {
      menuNote = result.type === 'failure'
        ? String(result.data?.error ?? t('home.menu.failed'))
        : t('home.menu.failed')
    }
  }

  // ── A guest's own someday ──

  // Not a list of their own, only a reminder of which places are theirs: the ones still waiting on me, and the
  // ones on my list that they'll hear about
  const theirs = $derived.by(() => {
    if (!data.suggested)
      return null

    const taken = new Set(data.suggested.flatMap(suggestion => suggestion.destinationId ?? []))

    return {
      waiting: data.suggested.filter(suggestion => suggestion.status === 'pending'),
      listed: data.someday.filter(place => place.following || taken.has(place.id)),
    }
  })
</script>

<svelte:head>
  <title>where.is.zealsprince.com</title>
</svelte:head>

<svelte:window
  onkeydown={(event) => {
    if (event.key === 'Escape')
      menu = null
  }}
  onpointerdown={(event) => {
    if (menu && !(event.target instanceof Element && event.target.closest('.map-menu')))
      menu = null
  }}
/>

<LinkPreview title="where.is.zealsprince.com" description={t('home.tagline')} />

<main class="atlas" class:folded={!open} class:reading={Boolean(selected)}>
  <h1 class="visually-hidden">{t('home.tagline')}</h1>

  <div class="chart" bind:this={chart} bind:offsetHeight={chartHeight}>
    <TripMap
      class="spread"
      stops={pins}
      {markers}
      dayTrips={data.dayTrips}
      {homes}
      homeFor={hovered ?? selected?.id ?? null}
      legs={data.legs}
      someday={data.somedayPins}
      letPageScroll={!wide.current}
      {reserveLeft}
      {reserveBottom}
      focus={selected?.id ?? null}
      {emphasis}
      {spot}
      onselect={pick}
      onpoint={owner
        ? openMenu
        : undefined}
      ontrace={(stop) => {
        passing = stop
      }}
    />

    {#if menu}
      <!-- A small card where I right-clicked, with what I can do at that spot -->
      <div class="map-menu" role="menu" aria-label={t('home.menu.label')} style:left="{menu.x}px" style:top="{menu.y}px">
        <p class="spot">{menu.lat.toFixed(4)}, {menu.lng.toFixed(4)}</p>
        <button type="button" role="menuitem" disabled={menuBusy} onclick={() => fromMenu('checkIn')}>{t('home.menu.checkIn')}</button>
        <button type="button" role="menuitem" disabled={menuBusy} onclick={() => fromMenu('someday')}>{t('home.menu.someday')}</button>
        {#if menuNote}
          <p class="note" role="status">{menuNote}</p>
        {/if}
      </div>
    {/if}
  </div>

  {#snippet filterBar()}
  {#if trips.length > 1}
    <nav class="filters" aria-label={t('home.filters.label')} {@attach dropdowns}>
      {#if options.modes.length > 1}
        <details class="filter" class:on={filter.mode}>
          <summary title={t('home.filters.mode')}>
            {#if filter.mode}
              <ModeGlyph mode={filter.mode} label={t(`look.modes.${filter.mode}`)} />
            {:else}
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label={t('home.filters.mode')}>
                <rect x="4" y="7" width="16" height="12" rx="2" /><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M9 11v4M15 11v4" />
              </svg>
            {/if}
          </summary>
          <ul class="menu plain-list">
            <li><a href={hrefFor(withFilter(page.url.searchParams, 'mode', null))} aria-current={filter.mode ? undefined : 'true'} data-sveltekit-replacestate data-sveltekit-reset="false">{t('home.filters.anyMode')}</a></li>
            {#each options.modes as mode (mode)}
              <li><a href={hrefFor(withFilter(page.url.searchParams, 'mode', mode))} aria-current={filter.mode === mode
                ? 'true'
                : undefined} data-sveltekit-replacestate data-sveltekit-reset="false"><ModeGlyph {mode} />{t(`look.modes.${mode}`)}</a></li>
            {/each}
          </ul>
        </details>
      {/if}
      <details class="filter" class:on={filter.country}>
        <summary title={t('home.filters.country')}>
          {#if filter.country}
            <Flag country={filter.country} />
            <span class="visually-hidden">{filter.country}</span>
          {:else}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label={t('home.filters.country')}>
              <circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3Z" />
            </svg>
          {/if}
        </summary>
        <ul class="menu plain-list">
          <li><a href={hrefFor(withFilter(page.url.searchParams, 'country', null))} aria-current={filter.country ? undefined : 'true'} data-sveltekit-replacestate data-sveltekit-reset="false">{t('home.filters.anyCountry')}</a></li>
          {#each options.countries as country (country)}
            <li><a href={hrefFor(withFilter(page.url.searchParams, 'country', country))} aria-current={filter.country === country
              ? 'true'
              : undefined} data-sveltekit-replacestate data-sveltekit-reset="false"><Flag {country} />{country}</a></li>
          {/each}
        </ul>
      </details>
      <details class="filter" class:on={filter.year}>
        <summary title={t('home.filters.year')}>
          {#if filter.year}
            <span class="year">{filter.year}</span>
          {:else}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label={t('home.filters.year')}>
              <rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" />
            </svg>
          {/if}
        </summary>
        <ul class="menu plain-list">
          <li><a href={hrefFor(withFilter(page.url.searchParams, 'year', null))} aria-current={filter.year ? undefined : 'true'} data-sveltekit-replacestate data-sveltekit-reset="false">{t('home.filters.anyYear')}</a></li>
          {#each options.years as year (year)}
            <li><a href={hrefFor(withFilter(page.url.searchParams, 'year', year))} aria-current={filter.year === year
              ? 'true'
              : undefined} data-sveltekit-replacestate data-sveltekit-reset="false">{year}</a></li>
          {/each}
        </ul>
      </details>
      {#if filtering(filter)}
        <a class="clear" href={hrefFor(withoutFilters(page.url.searchParams))} title={t('home.filters.clear')} data-sveltekit-replacestate data-sveltekit-reset="false">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" role="img" aria-label={t('home.filters.clear')}><path d="M6 6l12 12M18 6L6 18" /></svg>
        </a>
      {/if}
    </nav>
  {/if}
{/snippet}

{#snippet passport(compact: boolean)}
    <Passport
      {compact}
      holder={t('home.traveller')}
      fields={passportFields}
      code={`${trips.length} trips ${countries} countries`}
      countries={stamps}
      tripCount={trips.length}
      href={countryHref}
      stay
    />
  {/snippet}

  <!-- A pile of papers under the map's bottom edge. Hovering pulls it out, and the tab does the same for a
       finger or a keyboard -->
  <aside class="papers" class:pinned class:away={Boolean(selected)} inert={Boolean(selected)} style:--left="{reserveLeft}px" aria-label={t('passport.title')}>
    <span class="sheet back torn" aria-hidden="true"></span>
    <span class="sheet front torn" aria-hidden="true"></span>
    <button type="button" class="pull" aria-expanded={pinned} onclick={() => pinned = !pinned}>
      <span class="visually-hidden">{pinned
        ? t('home.tuckPassport')
        : t('home.pullPassport')}</span>
    </button>
    {@render passport(true)}
  </aside>

  <aside class="drawer" bind:this={drawer} bind:offsetWidth={drawerWidth} aria-label={t('home.index')}>
    <button type="button" class="tab" aria-expanded={open} aria-controls="drawer-body" onclick={() => open = !open}>
      <span class="visually-hidden">{open
        ? t('home.fold')
        : t('home.unfold')}</span>
    </button>

    <div class="body" id="drawer-body" bind:this={body} inert={!open && wide.current}>
      {#if selected}
        {@const trip = selected}
        <!-- A trip in one country stamps it once and leaves it off each place, as the trip page does -->
        {@const onlyCountry = trip.countries.length === 1
          ? trip.countries[0]
          : null}
        <div class="top" style:--stamp={trip.look.color}>
          <a class="return" href={resolve('/')} data-sveltekit-reset="false">{t('trip.allTrips')}</a>
          {#if trip.phase !== 'past'}
            <Stamp tone="sepia" size="small" tilt={-2}>{t(`home.phases.${trip.phase}`)}</Stamp>
          {/if}
          {#if trip.visibility !== 'public'}
            <Stamp size="small" tilt={3}>{t(`admin.trips.visibility.${trip.visibility}`)}</Stamp>
          {/if}
        </div>

        <!-- Everything in here that's drawn in the stamp red takes the trip's ink: pin numbers, the here-now mark, link underlines -->
        <article class="detail" style:--stamp={trip.look.color}>
          <h2>{trip.title}</h2>
          {#if trip.summary}
            <p class="summary">{trip.summary}</p>
          {/if}

          <div class="struck">
            <div class="entry">
              <TripStamp title={trip.title} startDate={trip.startDate} endDate={trip.endDate} shape={trip.look.stamp} color={trip.look.color} mode={trip.mode} tilt={-4} />
            </div>
            {#each trip.countries as country, index (country)}
              <span class="country">
                <Stamp variant="postage" color={trip.look.color} size="small" tilt={[-8, 6, 10][index]}><Flag {country} variant="stamp" />{country}</Stamp>
              </span>
            {/each}
          </div>

          <!-- Above the stops, so a long list never pushes the way into the trip off the bottom of the sidebar -->
          <a class="whole" href={resolve('/trips/[slug]', { slug: trip.slug })}>{t('home.openTrip')}</a>

          {#if trip.stops.length}
            <ol class="itinerary plain-list">
              {#each trip.stops as stop (stop.id)}
                <li class:passing={stop.id === passing}>
                  <span class="pin-number" class:base={stop.base} aria-hidden="true">{stopNumbers(trip.stops).get(stop.id) ?? ''}</span>
                  <div>
                    <h3><a href="{resolve('/trips/[slug]', { slug: trip.slug })}#stop-{stop.id}">{stop.name}</a>{#if stop.country && stop.country !== onlyCountry}, {stop.country}<Flag country={stop.country} />{/if}</h3>
                    {#if stop.id === trip.hereId}
                      <p class="here">{t('trip.here')}</p>
                    {/if}
                    {#if stop.arriveOn || stop.departOn}
                      <p class="when">{formatDateRange(stop.arriveOn, stop.departOn)}</p>
                    {/if}
                  </div>
                </li>
              {/each}
            </ol>
          {:else}
            <p>{t('trip.noStops')}</p>
          {/if}

          {#if trip.shots.photos.length}
            <!-- A taste of the photos at the foot of the trip, each a way into it -->
            <Prints
              class="taste"
              photos={trip.shots.photos}
              total={trip.shots.total}
              seed={trip.id}
              trip={trip.slug}
            />
          {/if}

          {#if similar.length}
            <section class="similar">
              <h3>{t('home.similar')}</h3>
              <ul class="plain-list">
                {#each similar as { trip: other, shared } (other.id)}
                  <li>
                    <a href={tripHref(other.slug)} data-sveltekit-reset="false" style:--trip={other.look.color}>
                      <span class="pin" aria-hidden="true"></span>{other.title}
                    </a>
                    <span class="when">{formatDateRange(other.startDate, other.endDate)}</span>
                    <span class="shared">{t('home.alsoAt', {
                      places: shared.join(', '),
                    })}</span>
                  </li>
                {/each}
              </ul>
            </section>
          {/if}
        </article>
      {:else}
        {#if !data.user}
          <aside class="tag invite">
            <p>{t('home.invite')}</p>
            <p class="links">
              <a href={resolve('/login')}>{t('home.signIn')}</a>
              <a href={resolve('/login?request')}>{t('home.requestAccess')}</a>
            </p>
          </aside>
        {/if}

        {#if theirs}
          <!-- The anchor brings a guest back here after the form posts and the page reloads -->
          <aside class="tag ask" id="suggest">
            <p class="label">{t('someday.heading')}</p>
            <form method="POST" action="?/suggest#suggest" use:enhance>
              <label for="suggest-place">{t('someday.ask')}</label>
              <div class="row">
                <input id="suggest-place" name="place" required maxlength="80" autocomplete="off" placeholder={t('someday.place')} value={form?.scope === 'suggest' && form.error
                  ? form.place
                  : ''} />
                <button type="submit">{t('someday.suggest')}</button>
              </div>
              <label class="with">
                <input type="checkbox" name="together" />
                {t('someday.together')}
              </label>
            </form>

            {#if form?.scope === 'suggest'}
              {#if form.error}
                <p role="alert">{form.error}</p>
              {:else if form.suggested}
                <p role="status">{t('someday.suggested')}</p>
              {/if}
            {/if}

            {#if theirs.waiting.length || theirs.listed.length}
              <p class="label yours">{t('someday.yours')}</p>
              <ul class="hints plain-list">
                {#each theirs.listed as place, index (place.id)}
                  <li>
                    <a href="#place-{place.id}" title={t('someday.onTheList')} onclick={(event) => {
                      event.preventDefault()
                      void point(`place-${place.id}`)
                    }}>
                      <Stamp tone="ink" size="small" edge="pill" tilt={index % 2
                        ? 2
                        : -2}>{place.name}</Stamp>
                    </a>
                  </li>
                {/each}
                {#each theirs.waiting as suggestion, index (suggestion.id)}
                  <li title={t(suggestion.together
                    ? 'someday.waitingTogether'
                    : 'someday.waiting')}>
                    <Stamp tone="sepia" size="small" tilt={index % 2
                      ? -2
                      : 2}>{suggestion.place}</Stamp>
                    <form method="POST" action="?/withdraw#suggest" use:enhance>
                      <input type="hidden" name="id" value={suggestion.id} />
                      <button type="submit" class="drop" aria-label={t('someday.withdraw', { place: suggestion.place })} title={t('someday.withdraw', { place: suggestion.place })}>×</button>
                    </form>
                  </li>
                {/each}
              </ul>
            {/if}
          </aside>
        {/if}

        {#if where}
          <!-- The answer to the site's question. No card around it, so it doesn't pass for one of the trips below,
               and every row under the headline is one link to the thing it names -->
          <section class="now" id="last-seen" class:lit={lit === 'last-seen'}>
            <p class="label">{t(where.state === 'trip'
              ? 'home.phases.now'
              : where.state === 'seen'
                ? 'home.lastSeen'
                : where.state === 'home'
                  ? where.home
                    ? 'home.atHome'
                    : 'home.rightNow'
                  : 'home.phases.next')}</p>

            {#if where.home}
              {@const home = where.home}
              <!-- Home is its own way to the map. Showing it takes scripts and coordinates, and without either it's only a name -->
              {#if hydrated && home.lat !== null && home.lng !== null}
                <button type="button" class="place go" title={t('home.showOnMap')} onclick={() => look(home)}>
                  <span>{home.name}{#if home.country}, {home.country}{/if}<Flag country={home.country} /></span>
                </button>
              {:else}
                <p class="place">{home.name}{#if home.country}, {home.country}{/if}<Flag country={home.country} /></p>
              {/if}
            {:else if where.state === 'home'}
              <p class="place">{t('home.atHome')}</p>
            {:else if where.state === 'trip' && !where.place}
              <p class="place">{where.trip.title}</p>
            {:else if where.place}
              <p class="place">
                {#if where.place.name}
                  {where.place.name}{#if where.place.country}, {where.place.country}{/if}
                {:else}
                  {where.place.country
                    ? t('home.somewhereIn', { country: where.place.country })
                    : t('home.somewhere')}
                {/if}
                <Flag country={where.place.country} />
              </p>
            {/if}

            {#if where.trip || where.seen || where.next}
              <ul class="leads plain-list">
                {#if where.trip}
                  <li>
                    <a class="lead" href={tripHref(where.trip.slug)} data-sveltekit-reset="false">
                      <span class="pin" style:--trip={inkOf(where.trip.slug)} aria-hidden="true"></span>
                      <span class="what">{where.trip.title}</span>
                      <time class="when" datetime={where.trip.until}>{t('home.until', {
                        date: formatDate(where.trip.until),
                      })}</time>
                    </a>
                  </li>
                {/if}

                {#if where.seen}
                  {@const seen = where.seen}
                  {@const text = seen.place && where.state === 'trip'
                    ? t('home.seenIn', { place: seen.place })
                    : t('home.lastSeen')}
                  <li>
                    <!-- Showing it on the map takes scripts and coordinates. Without either the row still says when -->
                    {#if hydrated && seen.lat !== null && seen.lng !== null}
                      <button type="button" class="lead" title={t('home.showOnMap')} onclick={() => look(seen)}>
                        <span class="pin star" aria-hidden="true">★</span>
                        <span class="what">{text}</span>
                        <time class="when" datetime={seen.pingedAt}>{formatRelative(seen.pingedAt, data.now)}</time>
                      </button>
                    {:else}
                      <p class="lead still">
                        <span class="pin star" aria-hidden="true">★</span>
                        <span class="what">{text}</span>
                        <time class="when" datetime={seen.pingedAt}>{formatRelative(seen.pingedAt, data.now)}</time>
                      </p>
                    {/if}
                    {#if seen.note}
                      <p class="said">{seen.note}</p>
                    {/if}
                  </li>
                {/if}

                {#if where.next}
                  <li>
                    <a class="lead" href={tripHref(where.next.slug)} data-sveltekit-reset="false">
                      <span class="pin" style:--trip={inkOf(where.next.slug)} aria-hidden="true"></span>
                      <span class="what">{where.state === 'next'
                        ? where.next.title
                        : t('home.nextTrip', { title: where.next.title })}</span>
                      <time class="when" datetime={where.next.startDate}>{formatRelative(where.next.startDate, data.now.slice(0, 10))}</time>
                    </a>
                  </li>
                {/if}
              </ul>
            {/if}
          </section>
        {/if}

        <!-- Someday sits between what's coming up and what's been, where a reader looking ahead still finds it -->
        {#snippet somedayList()}
          {#if data.someday.length}
            <!-- The anchor brings a reader back here after the follow button posts and the page reloads -->
            <section class="someday" id="someday">
              <div class="list-head">
                <h2>{t('someday.heading')}</h2>
                <button type="button" class="more" aria-expanded={allSomeday} aria-controls="someday-places" onclick={() => allSomeday = !allSomeday}>
                  {allSomeday
                    ? t('someday.fewer')
                    : t('someday.all', {
                        count: String(data.someday.length),
                      })}
                </button>
              </div>
              {#if allSomeday}
              <p class="intro">{t('someday.intro')}</p>
              <ul class="tickets plain-list" id="someday-places">
                {#each data.someday as place (place.id)}
                  <li class="ticket spot" id="place-{place.id}" class:lit={lit === `place-${place.id}`}>
                    <div class="face">
                      <h3>{place.name}</h3>
                      {#if place.country}
                        <p class="country">{place.country}<Flag country={place.country} /></p>
                      {/if}
                      {#if place.note}
                        <p class="about">{place.note}</p>
                      {/if}
                      {#if place.planned}
                        {#if place.trip}
                          <p class="action"><a href={tripHref(place.trip.slug)} data-sveltekit-reset="false">{t('someday.planned', { trip: place.trip.title })}</a></p>
                        {/if}
                      {:else if data.somedayFollow === 'reader'}
                        <form method="POST" action={place.following
                          ? '?/unfollow#someday'
                          : '?/follow#someday'} class="action" use:enhance>
                          <input type="hidden" name="destinationId" value={place.id} />
                          <button type="submit" aria-pressed={place.following}>{place.following
                            ? t('someday.following')
                            : t('someday.follow')}</button>
                        </form>
                      {:else if data.somedayFollow === 'everything'}
                        <p class="action"><a href={resolve('/me')}>{t('someday.everything')}</a></p>
                      {:else if data.somedayFollow === 'anonymous'}
                        <p class="action"><a href={resolve('/login')}>{t('someday.signIn')}</a></p>
                      {/if}
                    </div>
                  </li>
                {/each}
              </ul>
              {/if}
            </section>
          {/if}
        {/snippet}

        {#each groups as group (group.phase)}
          {#if group.phase === 'past'}
            {@render somedayList()}
          {/if}
          <!-- A lone run of past trips is just the trips, the phase headings only earn their place next to each other -->
          <div class="list-head">
            <h2>{t(`home.phases.${group.phase}`)}</h2>
            {#if group === groups[0]}
              {@render filterBar()}
            {/if}
          </div>
          <ul class="trips plain-list">
            {#each group.trips as trip (trip.id)}
              <li>
                <a
                  class="trip torn"
                  href={tripHref(trip.slug)}
                  data-sveltekit-reset="false"
                  onpointerenter={() => hovered = trip.id}
                  onpointerleave={() => hovered = null}
                  onfocus={() => hovered = trip.id}
                  onblur={() => hovered = null}
                  {@attach watched(trip.id)}
                >
                  <h3>
                    <span class="pin" style:--trip={trip.look.color} aria-hidden="true"></span>{trip.title}
                    {#if trip.mode}
                      <span class="card-mode" style:color={trip.look.color}><ModeGlyph mode={trip.mode} label={t(`look.modes.${trip.mode}`)} /></span>
                    {/if}
                  </h3>
                  {#if trip.summary}
                    <p class="summary">{trip.summary}</p>
                  {/if}
                  <span class="marks">
                    <Stamp color={trip.look.color} size="small" tilt={-2} postmark={trip.look.postmark} edge={trip.look.edge}>
                      <time datetime={trip.startDate}>{formatDateRange(trip.startDate, trip.endDate)}</time>
                    </Stamp>
                    {#each trip.countries as country, index (country)}
                      <Stamp variant="postage" color={trip.look.color} size="small" tilt={index % 2
                        ? 3
                        : -2}><Flag {country} variant="stamp" />{country}</Stamp>
                    {/each}
                  </span>
                </a>
              </li>
            {/each}
          </ul>
        {:else}
          <div class="list-head">
            <h2>{t('home.heading')}</h2>
            {@render filterBar()}
          </div>
          <p>{trips.length
            ? t('home.filters.none')
            : t('home.empty')}</p>
        {/each}
        {#if !groups.some(group => group.phase === 'past')}
          {@render somedayList()}
        {/if}

        <section class="carried">
          {@render passport(false)}
        </section>
      {/if}
    </div>
  </aside>
</main>

<style lang="scss">
  // ── The map and the sidebar ──

  // Narrow screens stack them: the map on top, the sidebar as the page under it
  .chart {
    height: 58dvh;
    min-height: 20rem;

    // Edge to edge, so the frame and shadow of the inline map go
    :global(.map.spread) {
      height: 100%;
      aspect-ratio: auto;
      border-width: 0 0 1px;
      border-radius: 0;
      box-shadow: none;
    }
  }

  .body {
    max-width: 40rem;
    margin: 0 auto;
    padding: 1.25rem 1rem 2.5rem;
  }

  .tab {
    display: none;
  }

  // On a phone the map stays pinned under the header, shorter, and the list scrolls up beneath it, lighting its
  // trips on the map the way the sidebar does. Sized to the small viewport, so it doesn't resize while a browser's
  // toolbar slides in and out. Anything scrolled into view stops below it. A trip opened in the list reads as a page
  // of its own, so there the map scrolls away with it
  @media (max-width: 47.99rem) {
    .atlas {
      --map-height: max(14rem, 40svh);
      --below-map: calc(var(--header-height, 3.8rem) + var(--map-height));
    }

    .chart {
      height: var(--map-height);
      min-height: 0;
    }

    .atlas:not(.reading) {
      .chart {
        position: sticky;
        top: var(--header-height, 3.8rem);
        z-index: 2;
      }

      .drawer,
      .body :global([id]) {
        scroll-margin-top: calc(var(--below-map) + 0.75rem);
      }
    }
  }

  @media (min-width: 48rem) {
    // The map takes everything under the header and the sidebar lies on top of its left edge
    .atlas {
      position: relative;
      // The fallback covers the first paint, before the layout has measured its header
      height: calc(100dvh - var(--header-height, 3.8rem));
      min-height: 28rem;
      overflow: hidden;
    }

    .chart {
      position: absolute;
      inset: 0;
      height: auto;
      min-height: 0;
    }

    .drawer {
      position: absolute;
      top: 0;
      bottom: 0;
      left: 0;
      z-index: 3;
      width: min(25rem, 44vw);
      transition: translate 260ms ease;

      // The sidebar is a folded map laid over the real one. Its paper hangs past the top, bottom and left, so
      // the only torn edge in view is the one that runs down the map, and two creases cross it where it was
      // folded in three
      &::before {
        content: '';
        position: absolute;
        inset: -1rem 0 -1rem -1rem;
        z-index: -1;
        background-color: var(--paper);
        background-image:
          linear-gradient(to bottom, transparent calc(34% - 2px), color-mix(in srgb, var(--edge) 13%, transparent) calc(34% - 1px), var(--gloss) 34%, transparent calc(34% + 2px)),
          linear-gradient(to bottom, transparent calc(67% - 2px), color-mix(in srgb, var(--edge) 13%, transparent) calc(67% - 1px), var(--gloss) 67%, transparent calc(67% + 2px)),
          linear-gradient(color-mix(in srgb, var(--paper) 50%, transparent), color-mix(in srgb, var(--paper) 50%, transparent)),
          var(--grain-paper);
        background-size: auto, auto, auto, 512px;
        background-blend-mode: normal, normal, normal, var(--grain-blend);
        filter: url('#deckle') drop-shadow(1px 0 0 color-mix(in srgb, var(--edge) 22%, transparent)) drop-shadow(8px 0 12px color-mix(in srgb, var(--shade) 22%, transparent));
      }
    }

    .folded .drawer {
      translate: -100% 0;
    }

    .body {
      height: 100%;
      padding: 1.25rem 1.25rem 2.5rem;
      overflow-y: auto;
      overscroll-behavior: contain;
    }

    // A paper tab on the sidebar's outer edge, which stays on the map when the rest has folded away
    .tab {
      position: absolute;
      top: 1rem;
      left: 100%;
      display: grid;
      place-items: center;
      width: 1.9rem;
      height: 3.4rem;
      padding: 0;
      border: 1.5px dashed var(--line);
      border-left: 0;
      border-radius: 0 6px 6px 0;
      background: var(--paper);
      box-shadow: 6px 2px 12px -8px color-mix(in srgb, var(--shade) 45%, transparent);

      // A chevron from two borders, pointing the way the sidebar will go
      &::before {
        content: '';
        width: 0.5rem;
        height: 0.5rem;
        border: solid currentcolor;
        border-width: 0 0 2px 2px;
        translate: 0.12rem 0;
        rotate: 45deg;
      }
    }

    .folded .tab::before {
      translate: -0.12rem 0;
      rotate: 225deg;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .drawer {
      transition: none;
    }
  }

  // ── My passport ──

  .papers {
    display: none;
  }

  .carried {
    margin-top: 2.5rem;
  }

  // The same width roomy asks about in the script
  @media (min-width: 80rem) {
    .carried {
      display: none;
    }

    // Centred in what the sidebar leaves of the map, and pushed down until only its top edge shows
    .papers {
      --peek: 3.5rem;

      position: absolute;
      bottom: 0;
      left: calc(var(--left) + (100% - var(--left)) / 2);
      z-index: 2;
      display: block;
      width: min(52rem, calc(100% - var(--left) - 9rem));
      translate: -50% calc(100% - var(--peek));
      transition: translate 360ms cubic-bezier(0.2, 0.8, 0.2, 1);

      // Its bottom rim stays under the edge, so it never looks like it's floating
      &:hover,
      &:focus-within,
      &.pinned {
        translate: -50% 0.6rem;
      }

      &.away {
        translate: -50% 115%;
      }
    }

    // Loose sheets under the booklet, each at its own angle, so what slides out is a pile and not a panel
    .sheet {
      position: absolute;
      z-index: -1;
      width: 62%;
      height: 94%;
    }

    .back {
      top: -1.1rem;
      left: -3.5%;
      rotate: -3.5deg;
    }

    .front {
      top: -0.5rem;
      right: -4%;
      rotate: 2.5deg;

      --torn-paper: var(--paper-deep);
    }

    // A paper tab on the booklet's top edge, the same as the sidebar's
    .pull {
      position: absolute;
      bottom: 100%;
      left: 50%;
      display: grid;
      place-items: center;
      width: 3.4rem;
      height: 1.5rem;
      padding: 0;
      border: 1.5px dashed var(--line);
      border-bottom: 0;
      border-radius: 6px 6px 0 0;
      background: var(--paper);
      translate: -50% 0;

      &::before {
        content: '';
        width: 0.5rem;
        height: 0.5rem;
        border: solid currentcolor;
        border-width: 2px 0 0 2px;
        translate: 0 0.15rem;
        rotate: 45deg;
      }
    }

    .pinned .pull::before {
      translate: 0 -0.1rem;
      rotate: 225deg;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .papers {
      transition: none;
    }
  }

  // ── The list ──

  h2 {
    margin: 1.75rem 0 0.75rem;
    font-size: 1.3rem;
  }

  // A luggage tag at the top of the list: an invitation for a reader who isn't signed in, a question for one who is
  .tag {
    margin-bottom: 1.25rem;
    padding: 0.6rem 0.9rem;
    border: 1.5px dashed var(--line);
    border-radius: var(--radius);
    background: var(--paper-light);
    box-shadow: var(--shadow);
    rotate: -0.6deg;

    p {
      margin: 0;
    }
  }

  // ── A guest's own someday ──

  .ask {
    padding-bottom: 0.75rem;

    .label {
      color: var(--sepia);
      font-family: var(--font-type);
      font-size: 0.8rem;
      letter-spacing: 0.1em;
      text-transform: uppercase;
    }

    form {
      margin: 0;
    }

    label[for] {
      display: block;
      margin: 0.1rem 0 0.5rem;
      font-family: var(--font-type);
      font-size: 1.25rem;
      line-height: 1.2;
    }

    .row {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 0.5rem;
    }

    .row button {
      padding: 0.4rem 0.8rem;
      font-size: 0.85rem;
    }

    .with {
      display: flex;
      gap: 0.45rem;
      align-items: center;
      margin-top: 0.5rem;
      color: var(--ink-soft);
      font-size: 0.95rem;
    }

    [role] {
      margin-top: 0.5rem;
      font-size: 0.95rem;
    }

    .yours {
      margin-top: 0.85rem;
      padding-top: 0.6rem;
      border-top: 1.5px dashed var(--line);
    }
  }

  .hints {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 0.7rem;
    align-items: center;
    margin: 0.45rem 0 0;

    li {
      display: flex;
      gap: 0.15rem;
      align-items: center;
    }

    a {
      text-decoration: none;
    }
  }

  // Small enough to sit beside a stamp without passing for one
  .drop {
    display: grid;
    place-items: center;
    width: 1.15rem;
    height: 1.15rem;
    padding: 0;
    border: 0;
    border-radius: 50%;
    color: var(--sepia);
    font-family: var(--font-body);
    font-size: 1rem;
    line-height: 1;
    letter-spacing: 0;

    &:hover:not(:disabled) {
      background: var(--sepia);
      color: var(--paper-light);
    }
  }

  .links {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1rem;
    font-family: var(--font-type);
  }

  // ── Where I am ──

  .now {
    margin: 0 -0.5rem 0.5rem;
    padding: 0.25rem 0.5rem 0;
    border-radius: var(--radius);
    outline: 3px solid transparent;
    outline-offset: 2px;
    transition: outline-color 400ms ease-out;

    .label {
      margin: 0;
      color: var(--sepia);
      font-family: var(--font-type);
      font-size: 0.85rem;
      letter-spacing: 0.1em;
      text-transform: uppercase;
    }

    .place {
      margin: 0.1rem 0 0.75rem;
      font-family: var(--font-type);
      font-size: 1.7rem;
      line-height: 1.2;
    }

    // The place as a way to the map. Its arrow lines up with the ones on the rows under it
    .go {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 0.6rem;
      gap: 0.6rem;
      align-items: center;
      width: calc(100% + 0.5rem);
      margin-left: -0.5rem;
      padding: 0.15rem 0.5rem;
      border: 0;
      border-radius: var(--radius);
      background: none;
      color: var(--ink);
      letter-spacing: 0;
      text-align: left;

      &::after {
        content: '';
        width: 0.45rem;
        height: 0.45rem;
        border: solid var(--sepia);
        border-width: 2px 2px 0 0;
        rotate: 45deg;
      }

      &:hover,
      &:focus-visible {
        background: var(--paper-light);
        color: var(--ink);
      }
    }
  }

  .leads {
    margin: 0;
    border-bottom: 1.5px dashed var(--line);
  }

  // One row, one target: a mark for what it is, its name, when, and an arrow that says it goes somewhere
  .lead {
    display: grid;
    grid-template-columns: 1.1rem minmax(0, 1fr) auto 0.6rem;
    gap: 0.6rem;
    align-items: center;
    width: 100%;
    margin: 0;
    padding: 0.65rem 0.5rem;
    border: 0;
    border-top: 1.5px dashed var(--line);
    border-radius: 0;
    background: none;
    color: var(--ink);
    font-family: var(--font-body);
    font-size: 1rem;
    letter-spacing: 0;
    text-align: left;
    text-decoration: none;

    &::after {
      content: '';
      width: 0.45rem;
      height: 0.45rem;
      border: solid var(--sepia);
      border-width: 2px 2px 0 0;
      rotate: 45deg;
    }

    &:hover:not(.still),
    &:focus-visible {
      background: var(--paper-light);
      color: var(--ink);
    }

    .pin {
      justify-self: center;
    }

    .what {
      overflow: hidden;
      font-family: var(--font-type);
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .when {
      color: var(--sepia);
      font-size: 0.9rem;
      white-space: nowrap;
    }

    // A row with no time: the name takes that column too, so the arrow still sits at the end
    .what:last-child {
      grid-column: 2 / 4;
    }
  }

  // Nothing to press, so no arrow
  .still::after {
    visibility: hidden;
  }

  // The check-in's own pin, gold like the one on the map. Two classes, so it outranks the trip pin's colours
  .pin.star {
    display: grid;
    place-items: center;
    width: 1.1rem;
    height: 1.1rem;
    background: radial-gradient(circle at 35% 30%, color-mix(in srgb, var(--gold) 70%, #fff), var(--gold) 55%);
    box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--gold) 60%, #000);
    color: var(--ink);
    font-size: 0.6rem;
    line-height: 1;
  }

  .said {
    margin: -0.3rem 0 0.6rem 2.2rem;
    color: var(--ink-soft);
    font-size: 0.95rem;
  }

  // What a pin on the map pointed at
  .spot {
    border-radius: var(--radius);
    outline: 3px solid transparent;
    outline-offset: 4px;
    transition: outline-color 400ms ease-out;
  }

  .lit,
  .now.lit {
    outline-color: var(--gold);
  }

  .trips {
    display: grid;
    gap: 1rem;
    margin: 0;
  }

  // A small postcard per trip. The whole card is the link
  .trip {
    display: grid;
    gap: 0.5rem;
    padding: 0.9rem 1rem 0.85rem;
    color: inherit;
    text-decoration: none;
    transition: translate 160ms ease-out;

    // Lifts off the pile under the pointer: a little higher, with a longer shadow
    &:hover,
    &:focus-visible {
      --torn-lift: 0 12px 16px color-mix(in srgb, var(--shade) 22%, transparent);

      color: inherit;
      translate: 0 -2px;
    }

    h3 {
      display: flex;
      gap: 0.5rem;
      align-items: center;
      margin: 0;
      font-size: 1.2rem;
    }

    .summary {
      display: -webkit-box;
      margin: 0;
      overflow: hidden;
      color: var(--ink-soft);
      font-size: 0.95rem;
      line-height: 1.45;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      line-clamp: 2;
    }
  }

  // Struck in the trip's ink after its name, small enough to read as part of the title
  .card-mode {
    flex: none;
    margin-inline-start: auto;
    font-size: 1.05rem;
    line-height: 1;
    opacity: 0.8;
  }

  // The head of the trip's pin, so a card and its pins on the map are one colour
  .pin {
    flex: none;
    width: 0.85rem;
    height: 0.85rem;
    border-radius: 50%;
    background: radial-gradient(circle at 35% 30%, color-mix(in srgb, var(--trip) 70%, #fff), var(--trip) 55%);
    box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--trip) 62%, #000);
  }

  // The heading and the filter icons share a line, the icons pushed to its far end
  .list-head {
    display: flex;
    gap: 0.75rem;
    align-items: center;
    justify-content: space-between;
    margin: 1.75rem 0 0.75rem;

    h2 {
      margin: 0;
    }
  }

  .filters {
    display: flex;
    flex: none;
    gap: 0.3rem;
    align-items: center;
    font-family: var(--font-type);
    font-size: 0.8rem;
  }

  .filter {
    position: relative;

    summary {
      display: grid;
      place-items: center;
      min-width: 1.9rem;
      height: 1.9rem;
      padding: 0 0.3rem;
      border: 1px dashed var(--line);
      border-radius: 4px;
      color: var(--ink-soft);
      font-size: 1.05rem;
      list-style: none;
      cursor: pointer;

      &::-webkit-details-marker {
        display: none;
      }

      svg {
        width: 1.05rem;
        height: 1.05rem;
      }
    }

    &.on summary {
      border: 1.5px solid var(--stamp);
      color: var(--stamp);
    }

    &[open] summary {
      background: var(--paper-light);
    }
  }

  .year {
    font-size: 0.75rem;
  }

  // Hangs from the icon's right edge, so it opens into the sidebar and not over the map
  .menu {
    position: absolute;
    top: calc(100% + 0.3rem);
    right: 0;
    z-index: 5;
    min-width: 11rem;
    max-height: 18rem;
    margin: 0;
    padding: 0.3rem;
    overflow-y: auto;
    border: 1px solid var(--line);
    border-radius: 4px;
    background: var(--paper-light);
    box-shadow: var(--shadow);

    a {
      display: flex;
      gap: 0.5rem;
      align-items: center;
      padding: 0.35rem 0.5rem;
      border-radius: 3px;
      color: inherit;
      text-decoration: none;

      &:hover,
      &:focus-visible {
        background: var(--paper-deep);
      }

      &[aria-current] {
        color: var(--stamp);
      }
    }
  }

  .clear {
    display: grid;
    place-items: center;
    width: 1.6rem;
    height: 1.6rem;
    color: var(--stamp);

    svg {
      width: 0.95rem;
      height: 0.95rem;
    }
  }

  .marks {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem 0.75rem;
    align-items: center;
  }

  @media (prefers-reduced-motion: reduce) {
    .trip {
      transition: none;

      &:hover,
      &:focus-visible {
        translate: none;
      }
    }
  }

  // ── One trip ──

  // The way back out is .return in app.scss, shared with the trip page. Not .back, which the passport's loose sheet
  // already answers to on wide screens

  // The panel's main way on, struck in the trip's ink with the same arrow as the rows on the list
  .whole {
    display: flex;
    gap: 0.75rem;
    align-items: center;
    justify-content: space-between;
    margin: 0 0 1.5rem;
    padding: 0.65rem 1rem;
    border-radius: var(--radius);
    background: var(--stamp);
    color: var(--paper-light);
    font-family: var(--font-type);
    font-size: 1.05rem;
    letter-spacing: 0.04em;
    text-decoration: none;

    &::after {
      content: '';
      flex: none;
      width: 0.5rem;
      height: 0.5rem;
      border: solid currentcolor;
      border-width: 2px 2px 0 0;
      rotate: 45deg;
    }

    // Toward the ink, which darkens by day and lightens at night, so the type keeps its contrast either way
    &:hover,
    &:focus-visible {
      background: color-mix(in srgb, var(--stamp) 80%, var(--ink));
      color: var(--paper-light);
    }
  }

  .detail {
    h2 {
      margin: 0 0 0.4rem;
      font-size: 1.7rem;
    }

    .summary {
      color: var(--ink-soft);
    }
  }

  // The way back with the trip's status beside it
  .top {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem 0.9rem;
    align-items: center;
    margin: 0 0 1rem;

    .return {
      margin: 0;
    }
  }

  // The trip's stamp with a postage stamp for each country stuck on around it, one at each of three corners
  .struck {
    position: relative;
    display: grid;
    place-items: center;
    margin: 1.5rem 0 2rem;
  }

  // A fifth bigger than its own size, which the stamp sets by shape
  .entry {
    zoom: 1.2;
  }

  .country {
    position: absolute;
    z-index: 1;

    &:nth-of-type(1) {
      top: -0.5rem;
      left: 0;
    }

    &:nth-of-type(2) {
      right: 0;
      bottom: -0.75rem;
    }

    &:nth-of-type(3) {
      top: -0.25rem;
      right: 0.25rem;
    }
  }

  // As wide as the column leaves once the pile's scatter has room
  .detail :global(.taste) {
    --print-width: min(100% - 2.5rem, 20rem);

    margin-block: 0.5rem 2rem;
  }

  .itinerary {
    display: grid;
    gap: 0.9rem;
    margin: 0 0 1.5rem;

    > li {
      display: grid;
      grid-template-columns: 1.3rem minmax(0, 1fr);
      gap: 0.7rem;
      align-items: start;
      margin-inline: -0.4rem;
      padding: 0.2rem 0.4rem;
      border-radius: var(--radius);
      transition: background-color 250ms ease-out;
    }

    .pin-number {
      margin-top: 0.15rem;
      transition: scale 250ms ease-out;
    }

    // Where the trip has got to as it plays out on the map, marked over like a highlighter in the trip's ink
    > li.passing {
      background: color-mix(in srgb, var(--stamp) 14%, transparent);

      .pin-number {
        scale: 1.2;
      }
    }

    h3 {
      margin: 0;
      font-size: 1.1rem;

      // Each place leads to its own part of the trip page
      a {
        color: inherit;
        text-decoration: none;

        &:hover,
        &:focus-visible {
          text-decoration: underline;
          text-decoration-color: var(--stamp);
        }
      }
    }

    p {
      margin: 0;
    }
  }

  .map-menu {
    position: fixed;
    z-index: 30;
    display: grid;
    gap: 0.35rem;
    min-width: 11rem;
    padding: 0.6rem;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--paper-light);
    box-shadow: 0 6px 18px rgb(0 0 0 / 18%);

    button {
      text-align: start;
    }

    .spot,
    .note {
      margin: 0;
      color: var(--ink-soft);
      font-family: var(--font-type);
      font-size: 0.75rem;
    }
  }

  .similar {
    margin: 2rem 0 0;

    h3 {
      margin: 0 0 0.6rem;
      font-family: var(--font-type);
      font-size: 0.8rem;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--sepia);
    }

    ul {
      display: grid;
      gap: 0.7rem;
    }

    li {
      display: grid;
    }

    a {
      font-size: 1.05rem;
    }

    .pin {
      display: inline-block;
      width: 0.6rem;
      height: 0.6rem;
      margin-inline-end: 0.45rem;
      border-radius: 50%;
      background: var(--trip);
    }

    .shared {
      color: var(--ink-soft);
      font-size: 0.9rem;
    }
  }

  .here {
    color: var(--stamp);
    font-family: var(--font-type);
    font-size: 0.8rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .when {
    color: var(--sepia);
    font-size: 0.95rem;
  }

  // ── Someday ──

  .someday {
    h2 {
      margin-bottom: 0.25rem;
    }
  }

  .intro {
    margin: 0 0 1rem;
    color: var(--sepia);
  }

  .tickets {
    display: grid;
    gap: 1rem;
    margin: 0;
  }

  .more {
    padding: 0.25rem 0.75rem;
    border: 1.5px dashed var(--line);
    border-radius: var(--radius);
    background: none;
    color: var(--ink-soft);
    font-family: var(--font-type);
    font-size: 0.9rem;
    cursor: pointer;

    &:hover,
    &:focus-visible {
      background: var(--paper-light);
      color: var(--ink);
    }
  }

  // A perforated edge like the postage stamps, around the dashed ring of the someday pin
  .ticket {
    --tilt: -0.6deg;

    display: flex;
    padding: 6px;
    background: radial-gradient(circle, transparent 2.6px, var(--paper-light) 3.1px) -5px -5px / 10px 10px;
    filter: drop-shadow(0 1px 2px color-mix(in srgb, var(--shade) 22%, transparent));
    rotate: var(--tilt);

    &:nth-child(even) {
      --tilt: 0.5deg;
    }

    h3 {
      margin: 0;
      font-size: 1.15rem;
    }

    p {
      margin: 0.25rem 0 0;
    }

    .action {
      padding-top: 0.6rem;
      font-family: var(--font-type);
      font-size: 0.9rem;
    }

    button {
      padding: 0.3rem 0.75rem;
      font-size: 0.85rem;
    }

    [aria-pressed='true'] {
      border-color: var(--sepia);
      color: var(--sepia);
    }
  }

  .face {
    display: flex;
    flex: 1;
    flex-direction: column;
    padding: 0.8rem 0.9rem 0.75rem;
    border: 1.5px dashed var(--sepia);
    background: var(--paper-light);
  }

  .country {
    color: var(--sepia);
    font-family: var(--font-type);
    font-size: 0.8rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .about {
    font-size: 0.95rem;
  }
</style>
