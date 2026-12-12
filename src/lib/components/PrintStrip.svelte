<script lang="ts">
  import { resolve } from '$app/paths'
  import { photoUrl, random } from '#lib/photos.ts'

  interface Shot {
    id: number
    caption: string | null
  }

  interface Props {
    photos: readonly Shot[]
    /** How many photos there are in all. The ones past the strip are counted on its last print */
    total?: number
    /** The trip they're from, where the strip leads */
    trip: string
    /** The space the trip is in */
    space?: string
    /** Read out for the whole strip, since the prints themselves are one link */
    label: string
    class?: string
  }

  const { photos, total = photos.length, trip, space, label, class: className = '' }: Props = $props()

  // Each print's lean comes from its photo, so a card looks the same on every visit
  const leans = $derived(photos.map(photo => (random(photo.id)() - 0.5) * 5))
  const more = $derived(total - photos.length)

  // A print whose file won't load stays a blank print, never the browser's broken image
  const missing = $state<Record<number, boolean>>({})
</script>

<!-- Prints laid in a row on the paper, overlapping a little, the last one saying how many more there are -->
<a class="strip {className}" href={resolve('/[[space=space]]/trips/[slug]', { space, slug: trip })} aria-label={label} style:--count={photos.length}>
  {#each photos as photo, index (photo.id)}
    <span class="print" style:rotate="{leans[index]}deg" style:z-index={photos.length - index}>
      {#if !missing[photo.id]}
        <img src={photoUrl(photo.id, 'thumb')} alt={photo.caption ?? ''} loading="lazy" onerror={() => missing[photo.id] = true} />
      {:else}
        <span class="blank"></span>
      {/if}
      {#if index === photos.length - 1 && more > 0}
        <span class="more">+{more}</span>
      {/if}
    </span>
  {/each}
</a>

<style lang="scss">
  @use 'styles/type';

  .strip {
    display: grid;
    grid-template-columns: repeat(var(--count), minmax(0, var(--print-width, 9rem)));
    padding: 0.4rem 0.6rem 0.6rem;
    color: inherit;
    text-decoration: none;

    &:hover .print {
      translate: 0 -0.15rem;
    }
  }

  .print {
    position: relative;
    display: block;
    // Each print tucks under the one before it, so the row reads as laid down by hand
    margin-right: -0.6rem;
    padding: 0.3rem 0.3rem 0.9rem;
    background: var(--paper-light);
    box-shadow: var(--shadow);
    transition: translate 120ms ease-out;

    img,
    .blank {
      display: block;
      width: 100%;
      height: auto;
      aspect-ratio: 1;
      object-fit: cover;
    }

    .blank {
      background: color-mix(in srgb, var(--line) 35%, var(--paper));
    }
  }

  // Over the last print, how many more wait on the trip
  .more {
    position: absolute;
    inset: 0.3rem 0.3rem 0.9rem;
    display: grid;
    place-items: center;
    background: color-mix(in srgb, var(--paper-light) 62%, transparent);
    color: var(--ink);

    @include type.figure(1.35rem);
  }
</style>
