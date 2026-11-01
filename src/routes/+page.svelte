<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import Postcard from '#lib/components/Postcard.svelte'
  import Stamp from '#lib/components/Stamp.svelte'
  import TripMap from '#lib/components/TripMap.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  const { data }: PageProps = $props()
  const { t, formatDateRange, formatRelative } = useI18n()

  const mapped = $derived(data.trips
    .map(trip => ({
      trip,
      pins: data.pins.filter(pin => pin.tripId === trip.id),
    }))
    .filter(({ pins }) => pins.length))

  const markers = $derived(data.ping && data.ping.lat !== null && data.ping.lng !== null
    ? [
        { lat: data.ping.lat, lng: data.ping.lng, label: data.ping.place ?? '' },
      ]
    : [])

  const charted = $derived(Boolean(data.pins.length || markers.length || data.dayTrips.length || data.somedayPins.length))

  // The tag sits 1rem up from the bottom, matching .invite in the styles below
  const TAG_GAP = 16
  let inviteHeight = $state(0)
  const reserve = $derived(data.user
    ? 0
    : inviteHeight + TAG_GAP)
</script>

<svelte:head>
  <title>where.is.zealsprince.com</title>
  <meta name="description" content={t('home.tagline')} />
</svelte:head>

<main>
  <h1 class="visually-hidden">{t('home.tagline')}</h1>

  <!-- Signed out readers get the chart even when it's empty, so the invite always has somewhere to sit -->
  {#if charted || !data.user}
    <section class="atlas">
      <div class="view">
        <TripMap class="spread" stops={data.pins} {markers} dayTrips={data.dayTrips} someday={data.somedayPins} letPageScroll reserveBottom={reserve} />
        {#if !data.user}
          <aside class="invite" bind:offsetHeight={inviteHeight}>
            <p>{t('home.invite')}</p>
            <p class="links">
              <a href={resolve('/login')}>{t('home.signIn')}</a>
              <a href={resolve('/login')}>{t('home.requestAccess')}</a>
            </p>
          </aside>
        {/if}
      </div>
      {#if charted}
        <div class="page wide">
          <h2 class="visually-hidden">{t('home.onTheMap')}</h2>
          <ul class="legend plain-list">
            {#each mapped as { trip, pins } (trip.id)}
              <li>
                <a href={resolve('/trips/[slug]', { slug: trip.slug })}>{trip.title}</a>
                <ol class="plain-list">
                  {#each pins as pin (pin.id)}
                    <li><span class="pin-number" aria-hidden="true">{pin.position}</span>{pin.name}</li>
                  {/each}
                </ol>
              </li>
            {/each}
          </ul>
        </div>
      {/if}
    </section>
  {/if}

  <div class="page wide">
    {#if data.ping}
      {@const ping = data.ping}
      <Postcard tag="section" tilt={false} class="last-seen">
        <h2>{t('home.lastSeen')}</h2>
        {#if ping.redacted}
          <p class="place">{ping.country
            ? t('home.somewhereIn', { country: ping.country })
            : t('home.somewhere')}</p>
        {:else}
          <p class="place">{ping.place}{#if ping.country}, {ping.country}{/if}</p>
          {#if ping.note}
            <p>{ping.note}</p>
          {/if}
          {#if ping.tripSlug}
            <p><a href={resolve('/trips/[slug]', { slug: ping.tripSlug })}>{ping.tripTitle}</a></p>
          {/if}
        {/if}
        {#snippet address()}
          <Stamp tone="sepia" size="small" tilt={3} postmark>
            <time datetime={ping.pingedAt}>{formatRelative(ping.pingedAt, data.now)}</time>
          </Stamp>
        {/snippet}
      </Postcard>
    {/if}

    {#if data.someday.length}
      <!-- The anchor brings a reader back here after the follow button posts and the page reloads -->
      <section class="someday" id="someday">
        <h2>{t('someday.heading')}</h2>
        <p class="intro">{t('someday.intro')}</p>
        <ul class="tickets plain-list">
          {#each data.someday as place (place.id)}
            <li class="ticket">
              <div class="face">
                <h3>{place.name}</h3>
                {#if place.country}
                  <p class="country">{place.country}</p>
                {/if}
                {#if place.note}
                  <p class="note">{place.note}</p>
                {/if}
                {#if place.planned}
                  {#if place.trip}
                    <p class="action"><a href={resolve('/trips/[slug]', { slug: place.trip.slug })}>{t('someday.planned', { trip: place.trip.title })}</a></p>
                  {/if}
                {:else if data.somedayFollow === 'reader'}
                  <form method="POST" action={place.following
                    ? '?/unfollow#someday'
                    : '?/follow#someday'} class="action">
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
      </section>
    {/if}

    <h2>{t('home.heading')}</h2>
    {#if data.trips.length}
      <ul class="postcards plain-list">
        {#each data.trips as trip (trip.id)}
          <Postcard tag="li" lift>
            <h3><a href={resolve('/trips/[slug]', { slug: trip.slug })}>{trip.title}</a></h3>
            {#if trip.summary}
              <p>{trip.summary}</p>
            {/if}
            {#snippet address()}
              <Stamp tone="ink" size="small" tilt={2} postmark>
                <time datetime={trip.startDate}>{formatDateRange(trip.startDate, trip.endDate)}</time>
              </Stamp>
              {#each trip.countries as country, index (country)}
                <Stamp variant="postage" size="small" tilt={index % 2
                  ? 3
                  : -2}>{country}</Stamp>
              {/each}
            {/snippet}
          </Postcard>
        {/each}
      </ul>
    {:else}
      <p>{t('home.empty')}</p>
    {/if}
  </div>
</main>

<style lang="scss">
  .view {
    position: relative;
    // The fallback covers the first paint, before the layout has measured its header
    height: calc(100dvh - var(--header-height, 3.8rem));
    min-height: 24rem;

    // Edge to edge, so the frame and shadow of the inline map go
    :global(.map.spread) {
      height: 100%;
      aspect-ratio: auto;
      border-width: 0 0 1px;
      border-radius: 0;
      box-shadow: none;
    }
  }

  // A luggage tag on the map, bottom left and clear of the zoom buttons, attribution and compass on the right
  .invite {
    position: absolute;
    bottom: 1rem;
    left: 1rem;
    z-index: 1;
    max-width: min(26rem, calc(100% - 5.5rem));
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

  .links {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1rem;
    font-family: var(--font-type);
  }

  :global(.last-seen) {
    max-width: 40rem;
    margin: 0 auto 2rem;

    h2 {
      margin: 0 0 0.25rem;
      color: var(--sepia);
      font-size: 0.95rem;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }
  }

  .place {
    margin-bottom: 0.25rem;
    font-family: var(--font-type);
    font-size: 1.45rem;
  }

  .legend {
    display: grid;
    gap: 0.5rem;
    font-size: 0.95rem;

    > li {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem 1rem;
      align-items: baseline;
    }

    a {
      font-family: var(--font-type);
    }

    ol {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem 0.9rem;
      margin: 0;
      color: var(--sepia);

      li {
        display: flex;
        gap: 0.3rem;
        align-items: center;
      }
    }
  }

  .someday {
    margin: 0 0 2.5rem;

    h2 {
      margin-bottom: 0.25rem;
    }
  }

  .intro {
    margin: 0 0 1.25rem;
    color: var(--sepia);
  }

  .tickets {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr));
    gap: 1.25rem;
    margin: 0;
  }

  // A perforated edge like the postage stamps, around the dashed ring of the someday pin
  .ticket {
    --tilt: -0.8deg;

    display: flex;
    padding: 6px;
    background: radial-gradient(circle, transparent 2.6px, var(--paper-light) 3.1px) -5px -5px / 10px 10px;
    filter: drop-shadow(0 1px 2px rgb(31 58 95 / 22%));
    rotate: var(--tilt);

    &:nth-child(even) {
      --tilt: 0.7deg;
    }

    h3 {
      margin: 0;
      font-size: 1.2rem;
    }

    p {
      margin: 0.25rem 0 0;
    }

    // Pinned to the bottom, so the buttons line up across a row of cards
    .action {
      margin-top: auto;
      padding-top: 0.75rem;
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
    padding: 0.9rem 0.9rem 0.8rem;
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

  .note {
    font-size: 0.95rem;
  }

  .postcards {
    display: grid;
    gap: 1.75rem;
  }

  h3 {
    margin: 0 0 0.5rem;
    font-size: 1.45rem;

    a {
      text-decoration: none;

      &:hover {
        text-decoration: underline;
      }
    }
  }
</style>
