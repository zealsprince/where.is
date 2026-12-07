<script lang="ts">
  import type { Attachment } from 'svelte/attachments'
  import type { Thread } from '#lib/map/threads.ts'
  import { enhance } from '$app/forms'
  import PushPin from '#lib/components/PushPin.svelte'
  import VisibilityMenu from '#lib/components/VisibilityMenu.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { strung } from '#lib/map/strung.ts'
  import { photosByEntry, photoUrl, thumbSize, wallPrint } from '#lib/photos.ts'

  interface Shot {
    id: number
    caption: string | null
    stopName: string | null
    width: number
    height: number
    entryId: number | null
    visibility?: string | null
  }

  interface Props {
    photos: readonly Shot[]
    entries: readonly { id: number, title: string | null, date: string }[]
    owner: boolean
    // The trip's ink, for the pins and the string between them
    color?: string
    // A click on a print, for the page to open the viewer at that photo
    onview: (event: MouseEvent, index: number) => void
  }

  const { photos, entries, owner, color, onview }: Props = $props()
  const { t, formatDate } = useI18n()

  const byEntry = $derived(photosByEntry(photos))
  const photosOf = (entryId: number) => byEntry.get(entryId) ?? []

  // Two full rows to start with. How many fit across is read off the grid itself, since that depends on the window
  const ROWS = 2
  let columns = $state(6)
  let allPhotos = $state(false)

  // Put in runs by the entry they belong to, the rest at the end. A photo on an entry this reader can't see goes with
  // the rest
  const galleryGroups = $derived.by(() => {
    const groups = entries.flatMap(entry => photosOf(entry.id).length
      ? [
          {
            title: entry.title ?? formatDate(entry.date),
            photos: photosOf(entry.id),
          },
        ]
      : [])
    const shown = new Set(entries.map(entry => entry.id))
    const loose = photos.flatMap((photo, index) => photo.entryId === null || !shown.has(photo.entryId)
      ? [
          { ...photo, index },
        ]
      : [])

    return loose.length
      ? [
          ...groups,
          {
            title: t('trip.otherPhotos'),
            photos: loose,
          },
        ]
      : groups
  })
  const grouped = $derived(galleryGroups.length > 1)

  // One run of prints either way, so grouping never breaks the grid. Grouped, the first print of each entry's photos
  // carries the entry's title. Folded up, the first two rows of that
  const everyPrint = $derived(grouped
    ? galleryGroups.flatMap((group, run) => group.photos.map((photo, at) => ({
        photo,
        index: photo.index,
        run,
        title: at === 0
          ? group.title
          : null,
      })))
    : photos.map((photo, index) => ({ photo, index, run: 0, title: null })))
  const prints = $derived(allPhotos
    ? everyPrint
    : everyPrint.slice(0, columns * ROWS))

  // A string from pin to pin along each row of a run. It stops at the end of a row, so it never cuts across the
  // photos below. An end's lat is the print's place in the grid, which is how strung finds its pin
  const strings = $derived(prints.flatMap((print, at): Thread[] => {
    const next = prints[at + 1]
    const sameRow = Math.floor(at / columns) === Math.floor((at + 1) / columns)

    return next && next.run === print.run && sameRow
      ? [
          {
            kind: 'route',
            from: { lat: at, lng: 0 },
            to: { lat: at + 1, lng: 0 },
            color,
          },
        ]
      : []
  }))

  // How wide a print is in a full row, so a short row can keep that size and sit in the middle
  let track = $state(0)
  const short = $derived(prints.length < columns)

  // Worked out the way auto-fill does it, from the 10rem least and the gap. Read off the grid instead, a short row
  // would report its own few columns and never grow back
  const countColumns: Attachment<HTMLElement> = (grid) => {
    const observer = new ResizeObserver(() => {
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
      const gap = 1.25 * rem
      columns = Math.max(1, Math.floor((grid.clientWidth + gap) / (10 * rem + gap)))
      track = (grid.clientWidth - gap * (columns - 1)) / columns
    })
    observer.observe(grid)
    return () => observer.disconnect()
  }
</script>

<section class="gallery">
  <h2>{t('trip.photos')}</h2>

  {#snippet print(photo: (typeof photos)[number], index: number, at: number, run: string | null)}
    {@const size = thumbSize(photo)}
    {@const hang = wallPrint(photo.id)}
    <!-- The print turns around its pin, which sits beside it so the string can run over the paper and under the pin -->
    <div class="hang" style:--pin-x="{hang.pin}%" style:--x="{hang.x}rem" style:--y="{hang.y}rem" style:--lean="{hang.rotate}deg">
    <figure title={photo.stopName ?? undefined} class:held={owner && photo.visibility} class:starts={run !== null}>
      {#if run !== null}
        <span class="run" title={run}>{run}</span>
      {/if}
      <a href={photoUrl(photo.id, 'large')} onclick={event => onview(event, index)}>
        <img src={photoUrl(photo.id, 'thumb')} alt={photo.caption ?? ''} loading="lazy" width={size.width} height={size.height} />
      </a>
      {#if photo.caption}
        <figcaption>{photo.caption}</figcaption>
      {/if}
      {#if owner}
        <!-- A disc in the corner for who sees it, opening onto the three choices. Saves as soon as one's picked -->
        <form method="POST" action="?/photoVisibility" class="seen" use:enhance={() => async ({ update }) => update({ reset: false })}>
          <input type="hidden" name="id" value={photo.id} />
          <VisibilityMenu value={photo.visibility ?? null} />
        </form>
      {/if}
    </figure>
    <span class="tip" data-tip={at} aria-hidden="true">
      <PushPin kind="minor" text="" tilt={hang.rotate * 3} {color} />
    </span>
    </div>
  {/snippet}

  <!-- The strings' canvas goes in first, under the prints' pins -->
  <div class="wall" style:--stamp={color} {@attach strung(strings)}>
    <div class="photos" class:short class:grouped style:--track={short
      ? `${track}px`
      : undefined} {@attach countColumns}>
      {#each prints as { photo, index, title }, at (photo.id)}
        {@render print(photo, index, at, title)}
      {/each}
    </div>
  </div>
  {#if photos.length > columns * ROWS}
    <button type="button" class="all-photos" aria-expanded={allPhotos} onclick={() => allPhotos = !allPhotos}>
      {allPhotos
        ? t('trip.fewerPhotos')
        : t('trip.allPhotos', {
            count: String(photos.length),
          })}
    </button>
  {/if}
</section>

<style lang="scss">
  // The same strip either side as the map's
  .gallery {
    margin-inline: clamp(0rem, 4vw - 1rem, 2rem);
  }

  // The strings hang over the prints and under their pins
  .wall {
    position: relative;
    isolation: isolate;

    > :global(canvas) {
      z-index: 1;
    }
  }

  .photos {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
    gap: 1.5rem 1.25rem;
    // Each print as tall as its own photo, so a landscape one next to a portrait doesn't sit in a stretched frame
    align-items: start;
    // The pin heads stand above the first row
    padding-top: 0.75rem;

    // Room above each row for the title that starts an entry's run, the first row too
    &.grouped {
      row-gap: 2.75rem;
      padding-top: 2rem;
    }

    // Too few to fill a row: each print stays the size it'd be in a full one, and the row sits in the middle
    &.short {
      grid-template-columns: repeat(auto-fit, var(--track));
      justify-content: center;
    }
  }

  // Where the pin goes in, a little way down from the print's top edge
  .hang {
    --pin-y: 0.6rem;

    position: relative;
  }

  figure {
    position: relative;
    margin: 0;
    padding: 0.5rem 0.5rem 0;
    border: 1px solid var(--line);
    background: var(--paper-light);
    box-shadow: var(--shadow);
    translate: var(--x) var(--y);
    rotate: var(--lean);
    transform-origin: var(--pin-x) var(--pin-y);

    a {
      display: block;
    }
  }

  figcaption {
    padding: 0.35rem 0.1rem 0.45rem;
    color: var(--sepia);
    font-family: var(--font-type);
    font-size: 0.8rem;
    line-height: 1.3;
  }

  figure:not(:has(figcaption)) {
    padding-bottom: 0.5rem;
  }

  // The first print of an entry's photos: its title in the gap above, and a thin rule down the gap before it
  figure.starts::before {
    content: '';
    position: absolute;
    top: -1.75rem;
    bottom: 0;
    left: -0.7rem;
    border-left: 1px dashed color-mix(in srgb, var(--sepia) 55%, transparent);
  }

  .run {
    position: absolute;
    bottom: calc(100% + 0.5rem);
    left: 0;
    max-width: calc(100% + 1rem);
    overflow: hidden;
    color: var(--sepia);
    font-family: var(--font-type);
    font-size: 0.72rem;
    letter-spacing: 0.06em;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  // A photo held back from some readers, so I can tell at a glance which ones aren't shown to everyone
  figure.held {
    border-style: dashed;
    border-color: var(--ink-soft);
  }

  // A photo with its menu open sits over the ones beside it, which each tilt in a layer of their own
  figure:has(.seen :global([aria-expanded='true'])) {
    z-index: 5;
  }

  // The needle tip on the print's own pin point, which stays put as the print turns
  .tip {
    position: absolute;
    top: var(--pin-y);
    left: var(--pin-x);
    z-index: 2;
    translate: var(--x) var(--y);
    pointer-events: none;
  }

  // A small paper disc in the photo's top corner
  .seen {
    position: absolute;
    top: 0.85rem;
    right: 0.85rem;
    width: 1.9rem;
    height: 1.9rem;
  }

  .all-photos {
    display: block;
    margin: 1.5rem auto 0;
    padding: 0.45rem 1.1rem;
    border: 1.5px dashed var(--line);
    border-radius: var(--radius);
    background: none;
    color: var(--ink-soft);
    font-family: var(--font-type);
    font-size: 0.95rem;
    cursor: pointer;

    &:hover,
    &:focus-visible {
      background: var(--paper-light);
      color: var(--ink);
    }
  }

  img {
    display: block;
    width: 100%;
    max-width: 100%;
    height: auto;
  }
</style>
