<script lang="ts">
  import { resolve } from '$app/paths'
  import PushPin from '#lib/components/PushPin.svelte'
  import { photoUrl, PILE, pileSpot, scatter } from '#lib/photos.ts'

  interface Shot {
    id: number
    caption: string | null
  }

  interface Props {
    photos: readonly Shot[]
    /** Where the pile and its tilts come from. The same seed lays the same pile on every visit */
    seed: number
    /** How many photos there are in all, for the count on the top print. The photos handed over by default */
    total?: number
    /** Every print leads into this trip. Left out, each one leads to its own large photo */
    trip?: string
    /** Takes the click instead of following the link, the photo viewer say */
    onopen?: (event: MouseEvent, index: number) => void
    class?: string
  }

  const { photos, seed, total = photos.length, trip, onopen, class: className = '' }: Props = $props()
  const pile = $derived(scatter(seed, photos.length))
  const spot = $derived(pileSpot(seed))
</script>

<!-- A few photos dropped on the paper, the rest a click away -->
<div class="prints {className}" style:--shift="{pile.shift}rem" style:--rise="{pile.rise}rem">
  {#each pile.prints as print, index (photos[index].id)}
    {@const photo = photos[index]}
    <a
      class="print"
      href={trip
        ? resolve('/trips/[slug]', { slug: trip })
        : photoUrl(photo.id, 'large')}
      onclick={onopen && (event => onopen(event, index))}
      style:translate="{print.x}rem {print.y}rem"
      style:rotate="{print.rotate}deg"
      style:--depth={PILE - index}
    >
      <img src={photoUrl(photo.id, 'thumb')} alt={photo.caption ?? ''} loading="lazy" />
      {#if index === 0 && total > PILE}
        <span class="more">+{total - PILE}</span>
      {/if}
      {#if index === 0}
        <!-- Pinned down wherever the pin happened to go in -->
        <span class="pin" style:left="{spot.x}%" style:top="{spot.y}%" aria-hidden="true">
          <PushPin kind="minor" text="" tilt={-print.rotate * 4} />
        </span>
      {/if}
    </a>
  {/each}
</div>

<style lang="scss">
  // The prints share one spot and scatter() pushes each off it, so the pile is as tall as one print and the ones
  // underneath show a corner
  .prints {
    display: grid;
    width: var(--print-width, min(100%, 11rem));
    margin: 0.5rem auto 1.25rem;
    translate: var(--shift) var(--rise);
  }

  .print {
    position: relative;
    z-index: var(--depth);
    display: block;
    grid-area: 1 / 1;
    padding: 0.35rem 0.35rem 1.1rem;
    background: var(--paper-light);
    box-shadow: var(--shadow);

    // Tabbed to, one under the others comes up so you can see where you are. A pointer just clicks it
    &:focus-visible {
      z-index: 10;
    }

    img {
      display: block;
      width: 100%;
      height: auto;
      aspect-ratio: 4 / 3;
      object-fit: cover;
    }
  }

  .pin {
    position: absolute;
    pointer-events: none;
  }

  .more {
    position: absolute;
    right: 0.4rem;
    bottom: 0.15rem;
    font-family: var(--font-type);
    font-size: 0.75rem;
    color: var(--ink-soft);
  }
</style>
