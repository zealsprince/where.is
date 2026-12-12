<script lang="ts">
  import type { Pin } from '#lib/map/bounds.ts'
  import type { Place } from '#lib/map/clusters.ts'
  import type { PinTarget } from '#lib/map/pins.ts'
  import type { PageData } from './$types'
  import { goto } from '$app/navigation'
  import { asset, resolve } from '$app/paths'
  import Flag from '#lib/components/Flag.svelte'
  import LinkPreview from '#lib/components/LinkPreview.svelte'
  import Person from '#lib/components/Person.svelte'
  import PrintStrip from '#lib/components/PrintStrip.svelte'
  import Stamp from '#lib/components/Stamp.svelte'
  import Tally from '#lib/components/Tally.svelte'
  import TripMap from '#lib/components/TripMap.svelte'
  import TripStamp from '#lib/components/TripStamp.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { inkColor, tripLook } from '#lib/look.ts'
  import { loginPath } from '#lib/next.ts'

  interface Props {
    landing: NonNullable<PageData['landing']>
    signedIn: boolean
  }

  const { landing, signedIn }: Props = $props()
  const { t, formatDate, formatDateRange } = useI18n()

  const TITLE = 'where.is.zealsprince.com'

  // ── The map ──

  // Each traveller's places as plain dots in their own colour, rings where they're still to go, and the day's few
  // trips as pins and routes over them
  const travellers = $derived(landing.map.travellers.map(person => ({
    ...person,
    color: inkColor(person.ink),
  })))
  const byOwner = $derived(new Map(travellers.map(person => [person.id, person])))

  const places = $derived(travellers.flatMap(person => person.places.map(({ lat, lng, name, count, trip, planned }): Place => ({
    lat,
    lng,
    count,
    group: person.id,
    who: person.name,
    color: person.color,
    square: person.square,
    planned,
    title: planned
      ? t('landing.map.plannedPlace', { name, trip: person.trips[trip].title })
      : `${name}, ${person.trips[trip].title}`,
    target: { kind: 'main', tripId: person.trips[trip].id },
  }))))

  const featured = $derived(landing.map.featured.map(trip => ({
    ...trip,
    traveller: byOwner.get(trip.ownerId)!,
  })))
  const pins = $derived(featured.flatMap(trip => trip.stops.map(({ id, name, lat, lng, position, arrivedBy, base, stopover }): Pin => ({
    id,
    tripId: trip.id,
    name,
    lat,
    lng,
    position,
    color: trip.traveller.color,
    mode: arrivedBy ?? trip.mode ?? undefined,
    base,
    stopover,
  }))))

  // A pin or a dot leads into its trip, in its traveller's space
  const tripsById = $derived(new Map([
    ...featured.map(trip => [
      trip.id,
      { slug: trip.slug, space: trip.traveller.space },
    ] as const),
    ...travellers.flatMap(person => person.trips.map(trip => [
      trip.id,
      { slug: trip.slug, space: person.space },
    ] as const)),
  ]))

  function open(target: PinTarget) {
    const trip = target.tripId === undefined
      ? undefined
      : tripsById.get(target.tripId)
    if (trip)
      void goto(resolve('/[[space=space]]/trips/[slug]', { space: trip.space, slug: trip.slug }))
  }

  // ── The way in ──

  const offer = $derived(landing.mode === 'open'
    ? t('landing.join.open')
    : landing.mode === 'request'
      ? t('landing.join.request')
      : t('landing.join.invite'))

  // The masthead's picture is decoration. Should it fail to load, the paper behind it carries on without it
  let pictured = $state(true)
</script>

<svelte:head>
  <title>{TITLE}</title>
</svelte:head>

<LinkPreview title={TITLE} description={t('landing.description')} />

<main class="landing">
  <header class="masthead">
    {#if pictured}
      <img class="picture" src={asset('landing/masthead.webp')} alt="" width="1344" height="752" onerror={() => pictured = false} />
    {/if}
    <div class="headline">
      <p class="kicker">where.is</p>
      <h1>{t('landing.headline')}</h1>
      <p class="lede">{t('landing.lede')}</p>
      <p class="ways">
        {#if landing.own}
          <a class="action" href={resolve('/[[space=space]]', { space: landing.own })}>{t('landing.join.yours')}</a>
        {:else if !signedIn}
          <a class="action" href={resolve(loginPath('/'))}>{t('landing.join.signIn')}</a>
        {/if}
      </p>
    </div>
  </header>

  <div class="sheet">
    {#if pins.length || places.length}
      <section class="atlas" aria-labelledby="atlas-heading">
        <h2 id="atlas-heading">{t('landing.map.heading')}</h2>
        <p class="caption">{t('landing.map.caption')}</p>
        <TripMap class="atlas-map" stops={pins} {places} legs={landing.map.legs} letPageScroll onselect={open} />

        <div class="key">
          <ul class="legend">
            {#each travellers as person (person.id)}
              <li>
                <a href={resolve('/[[space=space]]', { space: person.space })}>
                  <span class="dot" class:square={person.square} style:--dot={person.color}></span>{person.name}
                </a>
              </li>
            {/each}
          </ul>

          {#if featured.length}
            <div class="featured">
              <h3>{t('landing.map.featured')}</h3>
              <ul>
                {#each featured as trip (trip.id)}
                  <li>
                    <span class="dot" class:square={trip.traveller.square} style:--dot={trip.traveller.color}></span>
                    <a href={resolve('/[[space=space]]/trips/[slug]', { space: trip.traveller.space, slug: trip.slug })}>{trip.title}</a>
                    <span class="by">{t('landing.map.by', { name: trip.traveller.name })}</span>
                  </li>
                {/each}
              </ul>
            </div>
          {/if}
        </div>
      </section>
    {/if}

    <section class="feed" aria-labelledby="feed-heading">
      <h2 id="feed-heading">{t('landing.feed.heading')}</h2>

      {#if landing.feed.items.length}
        <ol class="ledger items">
          {#each landing.feed.items as item (item.key)}
            <li class="item {item.kind}">
              <p class="meta">
                <span class="kind">{t(`landing.feed.${item.kind}`)}</span>
                <a class="whose" href={resolve('/[[space=space]]', { space: item.space })}>{item.name}</a>
                <time datetime={item.at}>{formatDate(item.at)}</time>
              </p>

              {#if item.kind === 'trip'}
                {@const look = tripLook(item.trip)}
                <a class="trip" href={resolve('/[[space=space]]/trips/[slug]', { space: item.space, slug: item.trip.slug })}>
                  <span class="stamp-slot">
                    <TripStamp title={item.trip.title} startDate={item.trip.startDate} endDate={item.trip.endDate} shape={look.stamp} color={look.color} mode={item.trip.mode} tilt={-4} />
                  </span>
                  <span class="about">
                    <strong class="title">{item.trip.title}</strong>
                    <span class="when">{formatDateRange(item.trip.startDate, item.trip.endDate)}</span>
                    {#if item.trip.countries.length}
                      <span class="countries">
                        {#each item.trip.countries as country, index (country)}
                          <Stamp variant="postage" color={look.color} size="small" tilt={[-8, 6, 10][index]}><Flag {country} variant="stamp" />{country}</Stamp>
                        {/each}
                      </span>
                    {/if}
                  </span>
                </a>
              {:else if item.kind === 'entry'}
                {@const href = resolve('/[[space=space]]/trips/[slug]', { space: item.space, slug: item.trip.slug })}
                <h3><a href="{href}{item.entry.stopId === null
                  ? ''
                  : `#stop-${item.entry.stopId}`}">{item.entry.title ?? item.trip.title}</a></h3>
                {#if item.entry.excerpt}
                  <p class="excerpt">{item.entry.excerpt}</p>
                {/if}
                {#if item.entry.title}
                  <p class="muted from">{t('landing.feed.from')} <a {href}>{item.trip.title}</a></p>
                {/if}
              {:else}
                {@const href = resolve('/[[space=space]]/trips/[slug]', { space: item.space, slug: item.trip.slug })}
                {@const counted = item.count === 1
                  ? t('landing.feed.photo')
                  : t('landing.feed.photosCounted')}
                <PrintStrip photos={item.photos} total={item.count} trip={item.trip.slug} space={item.space} label="{item.count} {counted}, {item.trip.title}" />
                <p class="from said">
                  <Tally glyph="camera" figure={item.count} caption={counted} />
                  {t('landing.feed.fromTrip')} <a {href}>{item.trip.title}</a>
                </p>
              {/if}
            </li>
          {/each}
        </ol>
      {:else if !landing.first}
        <p class="muted">{t('landing.feed.end')}</p>
      {:else}
        <!-- An empty site still says what it is and what will turn up here -->
        <div class="empty torn">
          <Stamp tone="sepia" size="small" tilt={-5}>where.is</Stamp>
          <p>{signedIn
            ? t('landing.feed.empty')
            : t('landing.feed.emptySignedOut')}</p>
        </div>
      {/if}

      <nav class="pages" aria-label={t('landing.feed.heading')}>
        {#if !landing.first}
          <a class="return" href={resolve('/[[space=space]]', {})}>{t('landing.feed.newest')}</a>
        {/if}
        {#if landing.feed.older}
          <a class="return older" href="{resolve('/[[space=space]]', {})}?before={encodeURIComponent(landing.feed.older)}">{t('landing.feed.older')}</a>
        {/if}
      </nav>
    </section>

    <aside class="side">
      <section class="travellers" aria-labelledby="travellers-heading">
        <h2 id="travellers-heading">{t('landing.travellers.heading')}</h2>
        <ul class="ledger people">
          {#each landing.travellers as person (person.id)}
            {@const where = person.whereabouts}
            <li>
              <a class="name" href={resolve('/[[space=space]]', { space: person.space })}>
                <Person name={person.name}>
                  {#if person.handle && person.name !== `@${person.handle}`}@{person.handle}{/if}
                </Person>
              </a>
              <Tally class="trips" glyph="route" figure={person.trips} caption={t('landing.travellers.trips')} stacked />
              {#if where?.state === 'trip'}
                <span class="where now">
                  {#if where.place}
                    {t('landing.travellers.at', { place: where.place.name })}<Flag country={where.place.country} />
                  {:else if where.trip}
                    {t('landing.travellers.onTrip', { trip: where.trip.title })}
                  {/if}
                </span>
              {:else if where?.state === 'home'}
                <span class="where">
                  {#if where.home}
                    {t('landing.travellers.homeIn', { place: where.home.name })}<Flag country={where.home.country} />
                  {:else}
                    {t('landing.travellers.home')}
                  {/if}
                </span>
              {:else if where?.state === 'next' && where.next}
                <span class="where">{t('landing.travellers.next', { trip: where.next.title })}</span>
              {/if}
            </li>
          {/each}
        </ul>
      </section>

      <section class="join torn" aria-labelledby="join-heading">
        <h2 id="join-heading">{t('landing.join.heading')}</h2>
        {#if !signedIn}
          <p>{t('landing.join.signedOut')}</p>
          {#if landing.signUps}
            <p>{t('landing.join.signUps')}</p>
          {/if}
          {#if landing.offered}
            <p class="muted">{offer}</p>
          {/if}
          <a class="action" href={resolve(loginPath('/'))}>{t('landing.join.signIn')}</a>
        {:else if landing.own}
          <a class="action" href={resolve('/[[space=space]]', { space: landing.own })}>{t('landing.join.yours')}</a>
        {:else if landing.waiting}
          <p>{t('landing.join.waiting')}</p>
          <a class="action" href={resolve('/space')}>{t('landing.join.check')}</a>
        {:else if landing.canStart}
          <p>{offer}</p>
          <a class="action" href={resolve('/space')}>{landing.mode === 'open'
            ? t('landing.join.start')
            : t('landing.join.ask')}</a>
        {:else}
          <p class="muted">{t('landing.join.invite')}</p>
        {/if}
      </section>
    </aside>
  </div>
</main>

<style lang="scss">
  .landing {
    max-width: 78rem;
    margin: 0 auto;
    padding: 0 1rem 3rem;
  }

  // ── Masthead ──

  // The picture fills the sheet from the right, and the left third it leaves empty holds the headline. Its height
  // is set here and never by the picture, so the page looks the same before it loads or if it never does
  .masthead {
    position: relative;
    display: grid;
    align-items: center;
    min-height: clamp(22rem, 40vw, 34rem);
    margin: 0 -1rem;
    overflow: hidden;
    border-bottom: 1.5px dashed var(--line);
  }

  // Printed into the paper: multiplied by day so its cream is the page's own, and its edges fade into the sheet
  .picture {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: right center;
    mix-blend-mode: var(--ink-blend);
    mask-image: linear-gradient(to right, transparent 27%, #000 52%, #000 94%, transparent 100%), linear-gradient(to top, transparent 0%, #000 14%);
    mask-composite: intersect;
    pointer-events: none;
    user-select: none;
  }

  // At night the engraving is turned to light lines on the dark desk, and the screen blend drops its paper
  :global(:root[data-theme='dark']) .picture {
    filter: invert(0.9) hue-rotate(180deg) saturate(0.75) brightness(0.85);
    opacity: 0.8;
  }

  .headline {
    position: relative;
    max-width: min(28rem, 36%);
    padding: 2.5rem 1.5rem 2.5rem clamp(1.25rem, 4vw, 3.5rem);
  }

  .kicker {
    margin: 0 0 0.6rem;
    color: var(--stamp);
    font-family: var(--font-type);
    font-size: 0.9rem;
    letter-spacing: 0.18em;
    text-transform: uppercase;
  }

  h1 {
    margin: 0 0 1rem;
    font-size: clamp(1.9rem, 3.2vw, 3rem);
    line-height: 1.08;
  }

  .lede {
    margin: 0 0 1.4rem;
    color: var(--ink-soft);
    font-size: 1.05rem;
    line-height: 1.55;
  }

  .ways {
    margin: 0;
  }

  // A link dressed as a button, the admin overview's
  .action {
    display: inline-block;
    padding: 0.5rem 1rem;
    border: 1.5px solid var(--ink);
    border-radius: var(--radius);
    background: color-mix(in srgb, var(--paper) 70%, transparent);
    font-family: var(--font-type);
    font-size: 0.95rem;
    letter-spacing: 0.04em;
    text-decoration: none;

    &:hover {
      background: var(--ink);
      color: var(--paper);
    }
  }

  // On a phone the picture is a band across the top with the headline under it
  @media (max-width: 52rem) {
    .masthead {
      align-items: end;
      min-height: 0;
      padding-top: 12rem;
    }

    .picture {
      height: 13rem;
      mask-image: linear-gradient(to top, transparent 0%, #000 30%);
      mask-composite: add;
    }

    .headline {
      max-width: none;
      padding: 1rem 1.25rem 2rem;
    }
  }

  // ── The sheet under it ──

  .sheet {
    display: grid;
    gap: 2.5rem;
    padding-top: 2rem;
  }

  h2 {
    margin: 0 0 1rem;
  }

  @media (min-width: 60rem) {
    .sheet {
      grid-template-columns: minmax(0, 1fr) 20rem;
      grid-template-areas:
        'atlas atlas'
        'feed side';
      gap: 2.5rem 3rem;
      align-items: start;
    }

    .atlas {
      grid-area: atlas;
    }

    .feed {
      grid-area: feed;
    }

    .side {
      grid-area: side;
    }
  }

  .atlas :global(.map.atlas-map) {
    aspect-ratio: auto;
    height: clamp(16rem, 42vh, 26rem);
  }

  .caption {
    margin: -0.5rem 0 1rem;
    color: var(--ink-soft);
  }

  // Whose colour is whose, and which trips are drawn in full
  .key {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem 2.5rem;
    justify-content: space-between;
    margin-top: 0.9rem;
    font-family: var(--font-type);
    font-size: 0.92rem;

    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
  }

  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 1.25rem;
    align-content: start;

    a {
      display: inline-flex;
      gap: 0.45rem;
      align-items: center;
      color: inherit;
      text-decoration: none;

      &:hover {
        color: var(--stamp);
        text-decoration: underline;
      }
    }
  }

  .featured {
    h3 {
      margin: 0 0 0.35rem;
      color: var(--sepia);
      font-size: 0.85rem;
      font-weight: normal;
      letter-spacing: 0.1em;
      text-transform: uppercase;
    }

    ul {
      display: grid;
      gap: 0.25rem;
    }

    li {
      display: flex;
      flex-wrap: wrap;
      gap: 0 0.45rem;
      align-items: center;
    }
  }

  .by {
    color: var(--ink-soft);
  }

  // The same disc the map draws for each traveller's places
  .dot {
    flex: none;
    width: 0.75rem;
    height: 0.75rem;
    box-sizing: border-box;
    border: 1.5px solid var(--paper);
    border-radius: 50%;
    background: var(--dot);
    box-shadow: 0 0 0 1px var(--dot);

    &.square {
      border-radius: 2px;
    }
  }

  // ── Feed ──

  .items {
    gap: 1rem;
  }

  .item {
    padding: 0.9rem 1.1rem 1rem;
  }

  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.75rem;
    align-items: baseline;
    margin: 0 0 0.6rem;
    font-family: var(--font-type);
    font-size: 0.85rem;
  }

  .kind {
    color: var(--sepia);
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  .whose {
    color: var(--ink);
  }

  time {
    margin-left: auto;
    color: var(--ink-soft);
  }

  a.trip {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem 1.25rem;
    align-items: center;
    color: inherit;
    text-decoration: none;

    &:hover .title {
      color: var(--stamp);
    }
  }

  .stamp-slot {
    flex: none;
    width: 7.5rem;
  }

  .about {
    display: grid;
    gap: 0.3rem;
    min-width: 0;
  }

  .title {
    font-family: var(--font-type);
    font-size: 1.25rem;
    font-weight: normal;
  }

  .when {
    color: var(--ink-soft);
  }

  .countries {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin-top: 0.2rem;
  }

  h3 {
    margin: 0 0 0.4rem;

    a {
      color: inherit;
      text-decoration: none;

      &:hover {
        color: var(--stamp);
      }
    }
  }

  .excerpt {
    margin: 0 0 0.5rem;
    line-height: 1.55;
  }

  .from {
    margin: 0;
    font-size: 0.92rem;
  }

  // The photos lead, the count and their trip said under them
  :global(.strip) + .said {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    align-items: baseline;
    margin-top: 0.5rem;
  }

  .empty {
    display: grid;
    gap: 0.75rem;
    justify-items: start;
    padding: 1.5rem 1.25rem;

    p {
      margin: 0;
      max-width: 34rem;
      color: var(--ink-soft);
    }
  }

  .pages {
    display: flex;
    gap: 1rem;
    margin-top: 1.5rem;
  }

  // The return tab, turned to point the other way: further back in time
  .older {
    flex-direction: row-reverse;

    &::before {
      rotate: -135deg;
      translate: -0.12rem 0;
    }
  }

  // ── Travellers and the way in ──

  .side {
    display: grid;
    gap: 2rem;
  }

  .people {
    gap: 0.6rem;

    // Who on the left with where they are under them, their trips standing on the right
    li {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 0.45rem 0.75rem;
      align-items: center;
      padding: 0.7rem 0.9rem;
    }
  }

  .name {
    min-width: 0;
    color: inherit;
    text-decoration: none;

    &:hover :global(strong) {
      color: var(--stamp);
      text-decoration: underline;
      text-decoration-color: var(--stamp);
    }
  }

  .where {
    display: flex;
    grid-column: 1 / -1;
    gap: 0.35rem;
    align-items: center;
    padding-top: 0.4rem;
    border-top: 1px dashed var(--line);
    color: var(--sepia);
    font-size: 0.92rem;

    // Away right now, marked with the gold of the pin that says where I am
    &.now::before {
      content: '';
      flex: none;
      width: 0.55rem;
      height: 0.55rem;
      border: 1px solid var(--ink);
      border-radius: 50%;
      background: var(--gold);
    }
  }

  .join {
    display: grid;
    gap: 0.6rem;
    justify-items: start;
    padding: 1.1rem 1.2rem 1.25rem;

    h2 {
      margin: 0;
    }

    p {
      margin: 0;
    }
  }
</style>
