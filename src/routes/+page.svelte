<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import { dateRange } from '#lib/dates.ts'

  const { data }: PageProps = $props()
</script>

<svelte:head>
  <title>where.is.zealsprince.com</title>
</svelte:head>

<main>
  <h1>Trips</h1>

  {#if data.trips.length}
    <ul>
      {#each data.trips as trip (trip.id)}
        <li>
          <h2><a href={resolve('/trips/[slug]', { slug: trip.slug })}>{trip.title}</a></h2>
          <p><time datetime={trip.startDate}>{dateRange(trip.startDate, trip.endDate)}</time></p>
          {#if trip.summary}
            <p>{trip.summary}</p>
          {/if}
        </li>
      {/each}
    </ul>
  {:else}
    <p>No trips yet.</p>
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
