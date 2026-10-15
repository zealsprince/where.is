<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import Postcard from '#lib/components/Postcard.svelte'
  import Stamp from '#lib/components/Stamp.svelte'
  import TripMap from '#lib/components/TripMap.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  const { data }: PageProps = $props()
  const { t, formatDateRange } = useI18n()

  const mapped = $derived(data.trips
    .map(trip => ({
      trip,
      pins: data.pins.filter(pin => pin.tripId === trip.id),
    }))
    .filter(({ pins }) => pins.length))
</script>

<svelte:head>
  <title>where.is.zealsprince.com</title>
</svelte:head>

<main class="page wide">
  <section class="hero">
    <h1><Stamp size="large" tilt={-4}>where.is</Stamp></h1>
    <p class="tagline">{t('home.tagline')}</p>
  </section>

  {#if data.pins.length}
    <section class="atlas">
      <TripMap stops={data.pins} />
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
            <Stamp tone="ink" size="small" tilt={2}>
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
</main>

<style lang="scss">
  .hero {
    padding: 2.5rem 0 1.5rem;
    text-align: center;

    h1 {
      margin: 0 0 1rem;
    }
  }

  .tagline {
    margin: 0 auto;
    max-width: 30rem;
    color: var(--sepia);
    font-size: 1.15rem;
    font-style: italic;
  }

  .atlas {
    margin: 1.5rem 0 2rem;
  }

  .legend {
    display: grid;
    gap: 0.5rem;
    margin-top: 0.75rem;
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
