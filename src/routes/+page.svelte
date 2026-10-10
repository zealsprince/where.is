<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import { useI18n } from '#lib/i18n/context.ts'

  const { data }: PageProps = $props()
  const { t, formatDateRange } = useI18n()
</script>

<svelte:head>
  <title>where.is.zealsprince.com</title>
</svelte:head>

<main>
  <h1>{t('home.heading')}</h1>

  {#if data.trips.length}
    <ul>
      {#each data.trips as trip (trip.id)}
        <li>
          <h2><a href={resolve('/trips/[slug]', { slug: trip.slug })}>{trip.title}</a></h2>
          <p><time datetime={trip.startDate}>{formatDateRange(trip.startDate, trip.endDate)}</time></p>
          {#if trip.summary}
            <p>{trip.summary}</p>
          {/if}
        </li>
      {/each}
    </ul>
  {:else}
    <p>{t('home.empty')}</p>
  {/if}
</main>

<style>
  main {
    max-width: 40rem;
    margin: 0 auto;
    padding: 1rem;
  }

  ul {
    list-style: none;
    padding: 0;
  }
</style>
