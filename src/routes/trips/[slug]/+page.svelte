<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import { useI18n } from '#lib/i18n/context.ts'
  import { photoUrl, thumbSize } from '#lib/photos.ts'

  const { data }: PageProps = $props()
  const { t, formatDate, formatDateRange } = useI18n()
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

  {#if data.entries.length}
    <h2>{t('trip.journal')}</h2>
    {#each data.entries as entry (entry.id)}
      <article>
        <h3>
          <time datetime={entry.date}>{formatDate(entry.date)}</time>{#if entry.title}, {entry.title}{/if}
        </h3>
        {#if entry.stopName}
          <p>{entry.stopName}</p>
        {/if}
        <!-- eslint-disable-next-line svelte/no-at-html-tags -- owner-authored markdown rendered in the load -->
        {@html entry.html}
      </article>
    {/each}
  {/if}

  {#if data.photos.length}
    <h2>{t('trip.photos')}</h2>
    <div class="photos">
      {#each data.photos as photo (photo.id)}
        {@const size = thumbSize(photo)}
        <figure title={photo.stopName ?? undefined}>
          <a href={photoUrl(photo.id, 'large')}>
            <img src={photoUrl(photo.id, 'thumb')} alt={photo.caption ?? ''} loading="lazy" width={size.width} height={size.height} />
          </a>
          {#if photo.caption}
            <figcaption>{photo.caption}</figcaption>
          {/if}
        </figure>
      {/each}
    </div>
  {/if}
</main>

<style>
  main {
    max-width: 40rem;
    margin: 0 auto;
    padding: 1rem;
  }

  .photos {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
    gap: 1rem;
  }

  figure {
    margin: 0;
  }

  img {
    max-width: 100%;
    height: auto;
  }
</style>
