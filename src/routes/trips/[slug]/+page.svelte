<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import { useI18n } from '#lib/i18n/context.ts'

  const { data }: PageProps = $props()
  const { t, formatDateRange } = useI18n()
</script>

<svelte:head>
  <title>{data.trip.title}</title>
</svelte:head>

<main>
  <p><a href={resolve('/')}>{t('trip.allTrips')}</a></p>

  <h1>{data.trip.title}</h1>
  <p><time datetime={data.trip.startDate}>{formatDateRange(data.trip.startDate, data.trip.endDate)}</time></p>
  {#if data.trip.summary}
    <p>{data.trip.summary}</p>
  {/if}

  <h2>{t('trip.stops')}</h2>
  {#if data.stops.length}
    <ol>
      {#each data.stops as stop (stop.id)}
        <li>
          <h3>{stop.name}{#if stop.country}, {stop.country}{/if}</h3>
          {#if stop.arriveOn || stop.departOn}
            <p>{formatDateRange(stop.arriveOn, stop.departOn)}</p>
          {/if}
          {#if stop.note}
            <p>{stop.note}</p>
          {/if}
        </li>
      {/each}
    </ol>
  {:else}
    <p>{t('trip.noStops')}</p>
  {/if}
</main>

<style>
  main {
    max-width: 40rem;
    margin: 0 auto;
    padding: 1rem;
  }
</style>
