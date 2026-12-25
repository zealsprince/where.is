<script lang="ts">
  import type { ResolvedPathname } from '$app/types'
  import type { MessageKey } from '#lib/i18n/index.ts'
  import type { Marker, Pin } from '#lib/map/bounds.ts'
  import type { PinTarget } from '#lib/map/pins.ts'
  import type { TripHome } from '#lib/map/threads.ts'
  import type { ActionData, PageData } from './$types'
  import { enhance } from '$app/forms'
  import { goto } from '$app/navigation'
  import { resolve } from '$app/paths'
  import { page } from '$app/state'
  import { onMount, tick, untrack } from 'svelte'
  import { MediaQuery } from 'svelte/reactivity'
  import { backStep } from '#lib/backstep.ts'
  import Empty from '#lib/components/Empty.svelte'
  import FilterBar from '#lib/components/FilterBar.svelte'
  import Flag from '#lib/components/Flag.svelte'
  import LinkPreview from '#lib/components/LinkPreview.svelte'
  import MapMenu from '#lib/components/MapMenu.svelte'
  import Passport from '#lib/components/Passport.svelte'
  import ModeGlyph from '#lib/components/postal/ModeGlyph.svelte'
  import Prints from '#lib/components/Prints.svelte'
  import Stamp from '#lib/components/Stamp.svelte'
  import TripMap from '#lib/components/TripMap.svelte'
  import TripStamp from '#lib/components/TripStamp.svelte'
  import { countryParams, matches, readFilter, tripParams } from '#lib/filters.ts'
  import { useI18n } from '#lib/i18n/context.ts'
  import { PHASES, today } from '#lib/itinerary.ts'
  import { tripLook } from '#lib/look.ts'
  import { stopNumbers } from '#lib/map/bounds.ts'
  import { MAP_CAP, tripStrengths, withHidden } from '#lib/map/emphasis.ts'
  import { stayDays } from '#lib/map/trace.ts'
  import { loginPath } from '#lib/next.ts'
  import { countryTally } from '#lib/passport.ts'
  import { POSTCARDS } from '#lib/postcards.ts'
  import { sheets } from '#lib/sheets.svelte.ts'
  import { similarTrips } from '#lib/similar.ts'
  import { spaceName } from '#lib/spaces.ts'

  interface Props {
    data: Extract<PageData, { landing: null }>
    form: ActionData
  }

  const { data, form }: Props = $props()
  const { t, formatDate, formatDateRange, formatRelative } = useI18n()

  // My own space says I. A traveller's says their name in the same places, so a reader knows whose map this is
  const whose = $derived(data.space && spaceName(data.space))
  const say = (mine: MessageKey, theirs: MessageKey) => whose
    ? t(theirs, { name: whose })
    : t(mine)

  const trips = $derived(data.trips.map(trip => ({
    ...trip,
    look: tripLook(trip),
  })))

  // ── Filters ──

  // The list shows the trips that match. The map keeps every trip and hides the rest, so filtering never rebuilds it
  const filter = $derived(readFilter(page.url.searchParams))
  const shown = $derived(trips.filter(trip => matches(trip, filter)))

  // Mine at the root, a traveller's at /@handle. Every link on the page stays inside the space it's on
  const space = $derived(page.params.space)
  const home = $derived(resolve('/[[space=space]]', { space }))

  const hrefFor = (params: { toString: () => string }) => {
    const query = params.toString()
    return query
      ? resolve(`${space ?? ''}?${query}`)
      : home
  }

  // Where a passport stamp leads: every trip that stopped in that country
  const countryHref = (country: string) => hrefFor(countryParams(country))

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

    return trip.stops.flatMap(({ id, name, lat, lng, position, arrivedBy, base, stopover }, index): Pin[] =>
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
              stopover,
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

  // The gold pin is home, when I'm there and it's on file
  const markers = $derived.by((): Marker[] => {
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

  // A card I point at or tab to has the map to itself until I leave it. Otherwise a trip under way does
  let hovered = $state<number | null>(null)
  const underway = $derived(trips.find(trip => trip.phase === 'now'))

  // Newest first, so a long list draws its latest trips and the older ones wait to be pointed at
  const emphasis = $derived(withHidden(tripStrengths({
    order: shown.toSorted((a, b) => b.startDate.localeCompare(a.startDate)).map(trip => trip.id),
    hover: hovered,
    underway: underway?.id ?? null,
    cap: MAP_CAP,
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

  // A trip stamps the passport once it has begun
  const begun = $derived(trips.filter(trip => trip.startDate <= today()))
  const stamps = $derived(countryTally(begun.map(trip => ({
    startDate: trip.startDate,
    countries: trip.stops.map(stop => stop.country),
  }))))
  const countries = $derived(stamps.length)

  // My name on my own passport, a traveller's on theirs
  const holder = $derived(whose ?? t('home.traveller'))

  const passportFields = $derived([
    {
      label: t('passport.name'),
      value: holder,
      wide: true,
    },
    ...data.home
      ? [
          {
            label: t('map.home'),
            value: [data.home.name, data.home.country].filter(Boolean).join(', '),
            country: data.home.country,
            glyph: 'house' as const,
            wide: true,
          },
        ]
      : [],
    {
      label: t('passport.trips'),
      value: String(begun.length),
      glyph: 'route' as const,
      count: true,
    },
    {
      label: t('passport.countries'),
      value: String(countries),
      glyph: 'globe' as const,
      count: true,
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

  // A new trip starts at its top, wherever the list was scrolled to, and the way back lands where the list was left.
  // On a phone the page scrolls, not the sidebar
  let listTop = 0
  let openTrip: number | null | undefined

  const scroller = () => wide.current
    ? body
    : window

  // Read before the trip takes the list's place, which can cut the scroll short
  $effect.pre(() => {
    const next = selected?.id ?? null
    if (next === null || openTrip !== null)
      return

    listTop = untrack(() => wide.current)
      ? body?.scrollTop ?? 0
      : window.scrollY
  })

  $effect(() => {
    const next = selected?.id ?? null
    const before = openTrip
    openTrip = next

    // Arriving, the scroll is the browser's to set. The same trip again is only the page's data reloading
    if (before === undefined || before === next)
      return

    // Untracked, or turning a phone sideways would count as opening a trip
    untrack(scroller)?.scrollTo({
      top: next === null
        ? listTop
        : 0,
    })
  })

  // On a phone my passport comes up over the page from its chip in the header, in place of sitting at the end of the
  // list. A stamp followed in it puts it away, and so does leaving the page
  let passportSheet = $state<HTMLDialogElement>()

  $effect(() => {
    if (sheets.passport && !passportSheet?.open)
      passportSheet?.showModal()
    else if (!sheets.passport && passportSheet?.open)
      passportSheet.close()
  })

  // Back puts it away too
  const passportStep = backStep(() => sheets.passport = false)
  $effect(() => {
    if (sheets.passport)
      untrack(passportStep.enter)
    else
      untrack(() => void passportStep.leave())
  })

  $effect(() => () => {
    passportStep.drop()
    sheets.passport = false
  })

  async function onPassportClick(event: MouseEvent) {
    if (event.target === passportSheet) {
      passportSheet?.close()
      return
    }

    const link = event.target instanceof Element && event.target.closest('a')
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return

    // The sheet's own step in the history goes first, or taking it out would undo the way the link went
    event.preventDefault()
    sheets.passport = false
    await passportStep.leave()
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- the link's own address, resolved where it's made
    await goto(link.href, { reset: false })
  }

  // The links in the sidebar say the same with data-sveltekit-reset: the map and the scroll stay where they are
  async function show(href: ResolvedPathname) {
    open = true
    await goto(href, { reset: false })

    // Under the map the sidebar may be off screen, so bring it up
    if (!wide.current)
      drawer?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  // A pin for a stop or a day trip opens its trip. A someday pin and the home pin point at their card in the list
  async function pick(target: PinTarget) {
    if (target.tripId !== undefined) {
      const trip = trips.find(({ id }) => id === target.tripId)
      if (trip)
        await show(tripHref(trip.slug))
      return
    }

    await show(home)
    await point(target.kind === 'someday'
      ? `place-${target.id}`
      : 'last-seen')
  }

  // Someday stays folded to its heading until a reader opens it, so it never pushes the trips down
  let allSomeday = $state(false)
  // Each country on the list once, in the list's order, for the line under the folded heading
  const somedayCountries = $derived([
    ...new Set(data.someday.flatMap(place => place.country ?? [])),
  ])

  // Lights a card in the list up and brings it into view. A place in a folded Someday opens it up first
  async function point(card: string) {
    lit = card
    if (card.startsWith('place-'))
      allSomeday = true
    await tick()
    document.getElementById(card)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  // ── A right click on the map, mine alone ──

  const owner = $derived(data.mine)
  let menu = $state<{ lat: number, lng: number, x: number, y: number } | null>(null)

  function openMenu(at: { lat: number, lng: number, x: number, y: number }) {
    menu = at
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
  <title>{whose
    ? t('theirs.title', { name: whose })
    : 'where.is.zealsprince.com'}</title>
</svelte:head>

<LinkPreview title={whose
  ? t('theirs.title', { name: whose })
  : 'where.is.zealsprince.com'} description={say('home.tagline', 'theirs.tagline')} />

<main class="atlas" class:folded={!open} class:reading={Boolean(selected)}>
  <h1 class="visually-hidden">{say('home.tagline', 'theirs.tagline')}</h1>

  <div class="chart">
    <TripMap
      class="spread"
      stops={pins}
      {markers}
      dayTrips={data.dayTrips}
      {homes}
      homeFor={hovered ?? selected?.id ?? null}
      legs={data.legs}
      someday={data.somedayPins}
      letPageScroll={!wide.current && Boolean(selected)}
      expandable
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
      {#key menu}
        <MapMenu at={menu} {underway} onclose={() => menu = null} />
      {/key}
    {/if}
  </div>

  <!-- The letter that opened on the way in, for whoever wants to read it again. It takes scripts to open. The letter is
       mine, so a traveller's space doesn't offer it. On a phone it waits at the foot of the list -->
  {#snippet reread(place: 'head' | 'foot')}
    {#if data.site && hydrated}
      <button type="button" class="reread {place}" aria-haspopup="dialog" onclick={() => sheets.letter = true}>
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <rect x="1.5" y="3.5" width="13" height="9" rx="1" />
          <path d="m2 4 6 4.8L14 4" />
        </svg>
        {t('home.about')}
      </button>
    {/if}
  {/snippet}

{#snippet passport(compact: boolean)}
    <Passport
      {compact}
      holder={holder}
      fields={passportFields}
      code={`${begun.length} trips ${countries} countries`}
      countries={stamps}
      tripCount={begun.length}
      href={countryHref}
      stay
      photo={data.portrait && `${resolve('/portrait')}?v=${encodeURIComponent(data.portrait)}`}
      editable={owner && data.site}
      photoError={form?.scope === 'portrait' && 'error' in form
        ? String(form.error)
        : null}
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
          <a class="return" href={home} data-sveltekit-reset="false">{t('trip.allTrips')}</a>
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
          <a class="whole" href={resolve('/[[space=space]]/trips/[slug]', { space, slug: trip.slug })}>{t('home.openTrip')}</a>

          {#if trip.stops.length}
            <ol class="itinerary plain-list">
              {#each trip.stops as stop (stop.id)}
                <li class:passing={stop.id === passing}>
                  <span class="pin-number" class:base={stop.base || stop.stopover} aria-hidden="true">{stopNumbers(trip.stops).get(stop.id) ?? ''}</span>
                  <div>
                    <h3><a href="{resolve('/[[space=space]]/trips/[slug]', { space, slug: trip.slug })}#stop-{stop.id}">{stop.name}</a>{#if stop.country && stop.country !== onlyCountry}, {stop.country}<Flag country={stop.country} />{/if}</h3>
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
            <Empty glyph="pin" text={t('trip.noStops')} />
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
        {#if data.space?.handle && whose}
          <!-- Whose space this is, at the top of the list where mine has the letter, and the way out to the site -->
          <aside class="tag whose">
            <p class="label">{t('theirs.address', { handle: `@${data.space.handle}` })}</p>
            <p class="name">{whose}</p>
            <p class="links"><a href={resolve('/[[space=space]]', {})}>{t('theirs.back')}</a></p>
          </aside>
        {/if}
        {@render reread('head')}
        {#if !data.user}
          <aside class="tag invite">
            <p>{say('home.invite', 'theirs.invite')}</p>
            <p class="links">
              <a href={resolve(loginPath(home))}>{t('home.signIn')}</a>
              <a href={resolve(loginPath(home, true))}>{t('home.requestAccess')}</a>
            </p>
          </aside>
        {:else if data.knock}
          <aside class="tag invite">
            <p>{say('home.knock', 'theirs.knock')}</p>
            <p class="links">
              <a href={resolve(loginPath(home, true))}>{t('home.requestAccess')}</a>
            </p>
          </aside>
        {/if}

        {#if where}
          <!-- The answer to the site's question. No card around it, so it doesn't pass for one of the trips below,
               and every row under the headline is one link to the thing it names -->
          <section class="now" id="last-seen" class:lit={lit === 'last-seen'}>
            <p class="label">{t(where.state === 'trip'
              ? 'home.phases.now'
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
                {where.place.name}{#if where.place.country}, {where.place.country}{/if}
                <Flag country={where.place.country} />
              </p>
            {/if}

            {#if where.trip || where.next}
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
              {#if !allSomeday && somedayCountries.length}
                <!-- Folded, a glance at where the places are -->
                <ul class="glance plain-list">
                  {#each somedayCountries as country (country)}
                    <li><Flag {country} />{country}</li>
                  {/each}
                </ul>
              {/if}
              {#if allSomeday}
              <p class="intro">{say('someday.intro', 'theirs.somedayIntro')}</p>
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
                      {:else if !POSTCARDS}
                        <!-- Postcards are switched off, so there's nothing to follow -->
                      {:else if data.somedayFollow === 'reader'}
                        <form method="POST" action={place.following
                          ? '?/unfollow#someday'
                          : '?/follow#someday'} class="action" use:enhance>
                          <input type="hidden" name="destinationId" value={place.id} />
                          <button type="submit" aria-pressed={place.following}>{place.following
                            ? say('someday.following', 'theirs.following')
                            : t('someday.follow')}</button>
                        </form>
                      {:else if data.somedayFollow === 'everything'}
                        <p class="action"><a href={resolve('/me')}>{t('someday.everything')}</a></p>
                      {:else if data.somedayFollow === 'anonymous'}
                        <p class="action"><a href={resolve('/login')}>{say('someday.signIn', 'theirs.signIn')}</a></p>
                      {/if}
                    </div>
                  </li>
                {/each}
              </ul>
              {/if}
            </section>
          {/if}

          <!-- A guest's suggestion goes right under the list it would join -->
          {#if theirs}
            <!-- The anchor brings a guest back here after the form posts and the page reloads -->
            <aside class="tag ask" id="suggest">
              <p class="label">{t('someday.heading')}</p>
              <form method="POST" action="?/suggest#suggest" use:enhance>
                <label for="suggest-place">{say('someday.ask', 'theirs.ask')}</label>
                <div class="joined">
                  <input id="suggest-place" name="place" required maxlength="80" autocomplete="off" placeholder={say('someday.place', 'theirs.place')} value={form?.scope === 'suggest' && form.error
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
                  <p role="status">{say('someday.suggested', 'theirs.suggested')}</p>
                {/if}
              {/if}

              {#if theirs.waiting.length || theirs.listed.length}
                <p class="label yours">{t('someday.yours')}</p>
                <ul class="hints plain-list">
                  {#each theirs.listed as place, index (place.id)}
                    <li>
                      <a href="#place-{place.id}" title={say('someday.onTheList', 'theirs.onTheList')} onclick={(event) => {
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
        {/snippet}

        {#each groups as group (group.phase)}
          {#if group.phase === 'past'}
            {@render somedayList()}
          {/if}
          <!-- A lone run of past trips is just the trips, the phase headings only earn their place next to each other -->
          <div class="list-head">
            <h2>{t(`home.phases.${group.phase}`)}</h2>
            {#if group === groups[0]}
              <FilterBar {trips} {filter} modeLabel={say('home.filters.mode', 'theirs.mode')} />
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
            <FilterBar {trips} {filter} modeLabel={say('home.filters.mode', 'theirs.mode')} />
          </div>
          <!-- Whoever keeps the space is pointed at where a trip is started. A reader is only told there's none to see -->
          {#if trips.length}
            <Empty glyph="compass" text={t('home.filters.none')}>
              <a href={home}>{t('home.filters.clear')}</a>
            </Empty>
          {:else if owner}
            <Empty size="page" glyph="route" text={t('home.emptyMine')}>
              <a href={resolve('/admin/trips')}>{t('admin.trips.new')}</a>
            </Empty>
          {:else}
            <Empty size="page" glyph="route" text={say('home.empty', 'theirs.empty')} />
          {/if}
        {/each}
        {#if !groups.some(group => group.phase === 'past')}
          {@render somedayList()}
        {/if}

        {@render reread('foot')}

        <section class="carried">
          {@render passport(false)}
        </section>
      {/if}
    </div>
  </aside>

  <!-- Held up from the header, and in here only to reach the passport snippet. A click that lands on the dialog and
       not on something inside it is a click on the table around the passport -->
  <dialog class="passport-sheet" bind:this={passportSheet} aria-label={t('passport.title')} onclose={() => sheets.passport = false} onclick={onPassportClick}>
    {#if sheets.passport}
      <div class="held">
        <button type="button" class="shut" onclick={() => passportSheet?.close()}>{t('viewer.close')}</button>
        {@render passport(false)}
      </div>
    {/if}
  </dialog>
</main>

<style lang="scss">
  @use 'styles/type';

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
      --map-height: max(11rem, 28svh);
      --below-map: calc(var(--header-height, 3.8rem) + var(--map-height));
    }

    .chart {
      height: var(--map-height);
      min-height: 0;

      // The map's own least height is taller than this and would hang over the list
      :global(.map.spread) {
        min-height: 0;
      }
    }

    .body {
      padding-top: 0.9rem;
    }

    // Brought up by a pin, a trip starts under the header and not behind it
    .drawer {
      scroll-margin-top: var(--header-height, 3.8rem);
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

  // Opened over the whole screen, the map goes over the header too
  .chart:has(:global(.map.expanded)) {
    z-index: 40;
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

  // On a phone it would sit under everything else on the page, so it's held up from the header instead
  @media (max-width: 47.99rem) {
    .carried {
      display: none;
    }
  }

  .passport-sheet {
    width: 100vw;
    max-width: none;
    height: 100dvh;
    max-height: none;
    margin: 0;
    padding: 1rem;
    overflow-y: auto;
    border: 0;
    background: transparent;
    color: inherit;

    &::backdrop {
      background: var(--scrim);
    }

    .held {
      display: grid;
      gap: 0.75rem;
      max-width: 40rem;
      margin: 0 auto;
    }

    .shut {
      justify-self: end;
      padding: 0.25rem 0.7rem;
      background: var(--paper-light);

      @include type.control-small;
    }
  }

  // ── Back to the letter ──

  .reread {
    display: inline-flex;
    gap: 0.4rem;
    align-items: center;
    margin: 0 0 1rem;
    padding: 0;
    border: 0;
    background: none;
    color: var(--ink-soft);

    @include type.control-small;

    text-decoration: underline dashed color-mix(in srgb, currentColor 45%, transparent);
    text-underline-offset: 0.25em;

    &:hover:not(:disabled) {
      background: none;
      color: var(--ink);
    }

    svg {
      width: 1rem;
      height: 1rem;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.3;
      stroke-linejoin: round;
    }
  }

  .reread.foot {
    display: none;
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

    @include type.heading;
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

  // The tag on a traveller's space: their address, their name, and the way back out to mine
  .whose {
    rotate: 0.5deg;

    .label {
      @include type.label;
    }

    .name {
      margin: 0.1rem 0 0.35rem;

      @include type.heading;

      overflow-wrap: anywhere;
    }
  }

  // ── A guest's own someday ──

  .ask {
    padding-bottom: 0.75rem;

    .label {
      @include type.eyebrow;
    }

    form {
      margin: 0;
    }

    label[for] {
      display: block;
      margin: 0.1rem 0 0.5rem;

      @include type.subheading;
      line-height: 1.2;
    }

    // The place and the button that sends it, one control, the button inked since it's the only thing to do here
    .joined button {
      background: var(--ink);
      color: var(--paper-light);

      @include type.control;

      &:hover:not(:disabled) {
        border-color: var(--stamp);
        background: var(--stamp);
      }
    }

    .with {
      display: flex;
      gap: 0.45rem;
      align-items: center;
      margin-top: 0.5rem;
      color: var(--ink-soft);

      @include type.body-small;
    }

    [role] {
      margin-top: 0.5rem;

      @include type.body-small;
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

    // More to hit than there is to see
    @media (pointer: coarse) {
      position: relative;

      &::after {
        content: '';
        position: absolute;
        inset: -0.7rem -0.35rem;
      }
    }

    &:hover:not(:disabled) {
      background: var(--sepia);
      color: var(--paper-light);
    }
  }

  .links {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1rem;

    @include type.control;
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

      @include type.eyebrow;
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

    @include type.body;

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

    &:hover,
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

      @include type.body-small;

      white-space: nowrap;
    }

    // A row with no time: the name takes that column too, so the arrow still sits at the end
    .what:last-child {
      grid-column: 2 / 4;
    }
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

      @include type.subheading;
    }

    .summary {
      display: -webkit-box;
      margin: 0;
      overflow: hidden;
      color: var(--ink-soft);

      @include type.body-small;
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

    @include type.control;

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

      @include type.heading;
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

      @include type.subheading;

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

  .similar {
    margin: 2rem 0 0;

    h3 {
      margin: 0 0 0.6rem;

      @include type.eyebrow;
    }

    ul {
      display: grid;
      gap: 0.7rem;
    }

    li {
      display: grid;
    }

    a {
      @include type.body;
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
      @include type.hint;
    }
  }

  .here {
    @include type.eyebrow;
    color: var(--stamp);
  }

  .when {
    color: var(--sepia);

    @include type.body-small;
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

  // Little country tags, wrapping onto another line when there are more than fit, like the site's other rows of tags
  .glance {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 0.45rem;
    margin: 0 0 1rem;
    padding: 0.2rem 0.1rem;

    li {
      display: inline-flex;
      flex: none;
      gap: 0.35rem;
      align-items: center;
      padding: 0.15rem 0.5rem;
      border: 1px dashed color-mix(in srgb, var(--sepia) 60%, transparent);
      border-radius: var(--radius);
      background: var(--paper-light);

      @include type.eyebrow;

      white-space: nowrap;
      rotate: -1deg;

      &:nth-child(even) {
        rotate: 1deg;
      }

      // First in the tag, so without the gap it keeps after a word
      :global(.flag) {
        height: 0.8em;
        margin-left: 0;
      }
    }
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

    @include type.control-small;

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

      @include type.subheading;
    }

    p {
      margin: 0.25rem 0 0;
    }

    .action {
      padding-top: 0.6rem;

      @include type.control;
    }

    button {
      padding: 0.3rem 0.75rem;

      @include type.control-small;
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
    @include type.eyebrow;
  }

  .about {
    @include type.body-small;
  }

  // ── On a phone ──

  // Last, so it has the final word over the rules above. The list opens on where I am and the trips, so the letter goes to its foot and the folded Someday is
  // only its heading
  @media (max-width: 47.99rem) {
    .reread.head,
    .glance {
      display: none;
    }

    .reread.foot {
      display: flex;
      min-height: 2.75rem;
      margin: 1.75rem auto 0;
    }

    .now .place {
      margin-bottom: 0.4rem;
      font-size: 1.45rem;
    }

    .list-head {
      margin-top: 1.1rem;
    }

    .trip .summary {
      -webkit-line-clamp: 1;
      line-clamp: 1;
    }
  }
</style>
