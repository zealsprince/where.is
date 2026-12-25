<script lang="ts">
  import type { Attachment } from 'svelte/attachments'
  import type { Drop, Spot } from '#lib/drag.ts'
  import type { Thread } from '#lib/map/threads.ts'
  import { enhance } from '$app/forms'
  import { untrack } from 'svelte'
  import { MediaQuery } from 'svelte/reactivity'
  import { act } from '#lib/act.ts'
  import MetadataChoice from '#lib/components/form/MetadataChoice.svelte'
  import ToolGlyph from '#lib/components/ToolGlyph.svelte'
  import VisibilityFilter from '#lib/components/VisibilityFilter.svelte'
  import VisibilityMenu from '#lib/components/VisibilityMenu.svelte'
  import { sortable } from '#lib/drag.ts'
  import { useI18n } from '#lib/i18n/context.ts'
  import { strung } from '#lib/map/strung.ts'
  import { photosByEntry, photoUrl, thumbSize, wallPrint } from '#lib/photos.ts'
  import { failureText, toast } from '#lib/toast.svelte.ts'

  interface Shot {
    id: number
    caption: string | null
    stopName: string | null
    width: number
    height: number
    entryId: number | null
    visibility?: string | null
    // False for a photo someone else put up, which the tools leave alone
    editable?: boolean
  }

  interface Props {
    photos: readonly Shot[]
    entries: readonly { id: number, title: string | null, date: string, stopId?: number | null }[]
    // Whoever may add to the trip: the prints drag, take new photos, and show who sees them
    owner: boolean
    // The trip's ink, for the string the prints hang on
    color?: string
    // A click on a print, for the page to open the viewer at that photo. It gets the photo ids in the order the wall
    // shows them and where the clicked one is in that, so the viewer steps through them the way they hang
    onview: (event: MouseEvent, index: number, order: number[]) => void
  }

  const { photos, entries, owner, color, onview }: Props = $props()
  const i18n = useI18n()
  const { t, formatDate } = i18n

  // ── Moves shown before they're saved ──

  // A print moves the moment it's set down, and the saves go out one after another behind it. Until they're all
  // back the wall keeps its own order and entries, since each save reloads the page's photos halfway through the rest
  let arranged = $state<{ order: number[], entries: Record<number, number | null> } | null>(null)
  let saving = $state<number[]>([])
  let queue: Promise<unknown> = Promise.resolve()

  const shownPhotos = $derived.by(() => {
    if (!arranged)
      return photos

    const { order, entries: moved } = arranged
    const byId = new Map(photos.map(photo => [photo.id, photo]))
    const known = order.flatMap(id => byId.get(id) ?? [])
    const fresh = photos.filter(photo => !order.includes(photo.id))

    return [
      ...known,
      ...fresh,
    ].map(photo => photo.id in moved
      ? {
          ...photo,
          entryId: moved[photo.id],
        }
      : photo)
  })

  // The same placing the server does in placePhotos, on the wall's own copy
  function arrange(id: number, to: { before: number | null, entryId?: number | null }) {
    const rest = shownPhotos.filter(photo => photo.id !== id)

    let at = rest.length
    if (to.before !== null) {
      at = Math.max(0, rest.findIndex(photo => photo.id === to.before))
    }
    else if (to.entryId !== undefined && to.entryId !== null) {
      const last = rest.findLastIndex(photo => photo.entryId === to.entryId)
      if (last >= 0)
        at = last + 1
    }

    const order = rest.map(photo => photo.id)
    order.splice(at, 0, id)
    arranged = {
      order,
      entries: to.entryId === undefined
        ? { ...arranged?.entries }
        : { ...arranged?.entries, [id]: to.entryId },
    }
  }

  // Shown at once with a spinner on the print, then saved in turn. A refusal says why and puts the wall back to what
  // the server holds
  function place(id: number, to: { before: number | null, entryId?: number | null }) {
    arrange(id, to)
    saving = [...saving, id]

    queue = queue.then(async () => {
      const result = await act('?/placePhotos', {
        id,
        ...to,
      }).catch(() => null)
      if (result?.type !== 'success') {
        toast(result
          ? failureText(result, i18n.t)
          : t('errors.failed'), 'error')
      }

      const at = saving.indexOf(id)
      saving = saving.toSpliced(at, 1)
      if (!saving.length)
        arranged = null
    })
  }

  // For the trip page, when a print is dropped on an entry's card
  export function placeOnEntry(id: number, entryId: number) {
    place(id, { before: null, entryId })
  }

  const byEntry = $derived(photosByEntry(shownPhotos))
  const photosOf = (entryId: number) => byEntry.get(entryId) ?? []

  // How many fit across is read off the grid itself, since that depends on the window
  let columns = $state(6)
  // A phone packs them three across as small squares, the same width the styles ask about
  const packed = new MediaQuery('width < 40rem')
  const PACKED_COLUMNS = 3
  // How many full rows to start with
  const ROWS = $derived(packed.current
    ? 4
    : 2)
  let allPhotos = $state(false)

  // Put in runs by the entry they belong to, the rest at the end. A photo on an entry this reader can't see goes with
  // the rest
  const galleryGroups = $derived.by(() => {
    const groups = entries.flatMap(entry => photosOf(entry.id).length
      ? [
          {
            entryId: entry.id as number | null,
            title: entry.title ?? formatDate(entry.date),
            photos: photosOf(entry.id),
          },
        ]
      : [])
    const shown = new Set(entries.map(entry => entry.id))
    const loose = shownPhotos.flatMap((photo, index) => photo.entryId === null || !shown.has(photo.entryId)
      ? [
          { ...photo, index },
        ]
      : [])

    return loose.length
      ? [
          ...groups,
          {
            entryId: null,
            title: t('trip.otherPhotos'),
            photos: loose,
          },
        ]
      : groups
  })
  const grouped = $derived(galleryGroups.length > 1)

  // Which prints show by who sees them, null for all. Only whoever adds to the trip gets to pick
  let seenBy = $state<string | null>(null)
  const sees = (photo: Shot, choice: string | null) => choice === null || (photo.visibility ?? '') === choice

  // The prints the filter showed when it was picked. One changed to someone else since stays where it was, dropped
  // off the string and faded, so nothing shifts under me. It's gone the next time a filter's picked
  let kept = $state<number[]>([])
  $effect.pre(() => {
    const choice = seenBy
    kept = untrack(() => photos.filter(photo => sees(photo, choice)).map(photo => photo.id))
  })
  const onWall = (photo: Shot) => sees(photo, seenBy) || kept.includes(photo.id)

  // One run of prints either way, so grouping never breaks the grid. Grouped, the first print of each entry's photos
  // carries the entry's title. Folded up, the first rows of that
  const everyPrint = $derived(galleryGroups
    .map(group => ({
      ...group,
      photos: group.photos.filter(onWall),
    }))
    .flatMap((group, run) => group.photos.map((photo, at) => ({
      photo,
      run,
      entryId: group.entryId,
      title: grouped && at === 0
        ? group.title
        : null,
    }))))
  const wallOrder = $derived(everyPrint.map(({ photo }) => photo.id))
  const prints = $derived(allPhotos
    ? everyPrint
    : everyPrint.slice(0, columns * ROWS))

  // A string from print to print along each row of a run, behind them. It stops at the end of a row, so it never cuts
  // across the photos below. An end's lat is the print's place in the grid, which is how strung finds where it hangs
  const strings = $derived(prints.flatMap((print, at): Thread[] => {
    const next = prints[at + 1]
    const sameRow = Math.floor(at / columns) === Math.floor((at + 1) / columns)

    // A print that's fallen off under the filter hangs on no string
    const hung = next && sees(print.photo, seenBy) && sees(next.photo, seenBy)

    return hung && next.run === print.run && sameRow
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
    const dense = packed.current
    const observer = new ResizeObserver(() => {
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
      const gap = (dense
        ? 0.5
        : 1.25) * rem
      columns = dense
        ? PACKED_COLUMNS
        : Math.max(1, Math.floor((grid.clientWidth + gap) / (10 * rem + gap)))
      track = (grid.clientWidth - gap * (columns - 1)) / columns
    })
    observer.observe(grid)
    return () => observer.disconnect()
  }

  // A print set down joins the run of the one it was set beside. Between two runs the spot alone can't tell which
  // one I meant, and the end of a run is the end of that entry's photos
  function spotOf({ before, near }: Spot) {
    const beside = everyPrint.find(print => print.photo.id === near)
    const next = everyPrint.find(print => print.photo.id === before)

    return {
      before: next && beside && next.run === beside.run
        ? before
        : null,
      // Only a wall in runs moves a photo between entries
      ...grouped && beside && { entryId: beside.entryId },
    }
  }

  function dropped(drop: Drop) {
    place(drop.id, spotOf(drop))
  }

  // New photos going in at one spot, from the + on a run or dropped in off the computer
  let adding = $state<{ entryId: number | null, before: number | null, title: string, files: File[] } | null>(null)
  let uploading = $state(false)

  function addTo(entryId: number | null, title: string, before: number | null = null, files: File[] = []) {
    adding = { entryId, before, title, files }
  }

  function filesDropped(files: File[], spot: Spot) {
    const { before, entryId } = spotOf(spot)
    const run = galleryGroups.find(group => group.entryId === (entryId ?? null))
    addTo(entryId ?? null, run?.title ?? t('trip.otherPhotos'), before ?? null, files)
  }

  async function upload(event: SubmitEvent) {
    event.preventDefault()
    if (!adding)
      return

    const form = new FormData(event.currentTarget as HTMLFormElement)
    const files = adding.files.length
      ? adding.files
      : form.getAll('photos').filter((file): file is File => file instanceof File && file.size > 0)
    const entry = entries.find(each => each.id === adding!.entryId)

    uploading = true
    const result = await act('?/addPhotos', {
      photos: files,
      entryId: adding.entryId,
      stopId: entry?.stopId ?? null,
      before: adding.before,
      metadata: String(form.get('metadata') ?? ''),
    })
    uploading = false

    if (result.type !== 'success') {
      toast(failureText(result, i18n.t), 'error')
      return
    }

    const { added = 0, failures = [] } = (result.data ?? {}) as { added?: number, failures?: { name: string, error: string }[] }
    if (added) {
      toast(t('trip.photosAdded', {
        count: String(added),
      }))
    }
    for (const failure of failures)
      toast(`${failure.name}: ${failure.error}`, 'error')
    adding = null
  }
</script>

<section class="gallery">
  <!-- The filter sits beside the title, so it showing up or going never moves the wall -->
  <div class="head">
    <h2>{t('trip.photos')}</h2>
    {#if owner && !grouped}
      <button type="button" class="glyph-button" title={t('trip.addPhotosHere')} aria-label={t('trip.addPhotosHere')} onclick={() => addTo(galleryGroups[0]?.entryId ?? null, galleryGroups[0]?.title ?? t('trip.otherPhotos'))}>
        <ToolGlyph tool="add" />
      </button>
    {/if}
    {#if owner}
      <VisibilityFilter {photos} bind:value={seenBy} />
    {/if}
  </div>

  <!-- Where new photos go: the run the + was on, or the spot they were dropped at -->
  {#if adding}
    <form class="adding form compact" onsubmit={upload}>
      <p class="into">{adding.files.length
        ? t('trip.dropInto', {
            count: String(adding.files.length),
            run: adding.title,
          })
        : t('trip.addInto', { run: adding.title })}</p>
      {#if !adding.files.length}
        <label>
          {t('trip.photoFiles')}
          <input type="file" name="photos" accept="image/jpeg,image/png,image/webp" multiple required />
        </label>
      {/if}
      <MetadataChoice />
      <div class="form-actions">
        <button type="submit" disabled={uploading}>{uploading
          ? t('trip.uploading')
          : t('trip.upload')}</button>
        <button type="button" onclick={() => adding = null}>{t('trip.cancel')}</button>
      </div>
    </form>
  {/if}

  {#snippet print(photo: Shot, at: number, run: { title: string, entryId: number | null } | null)}
    {@const size = thumbSize(photo)}
    {@const hang = wallPrint(photo.id)}
    <!-- The print turns around the point it hangs from, where the string meets it -->
    <div class="hang" data-drag={photo.id} data-no-drag={!owner || photo.editable === false
      ? ''
      : undefined} style:--pin-x="{hang.pin}%" style:--pin-y="{hang.pinY}rem" style:--x="{hang.x}rem" style:--y="{hang.y}rem" style:--lean="{hang.rotate}deg">
    <figure title={photo.stopName ?? undefined} class:held={owner && photo.visibility} class:starts={run !== null} class:off={!sees(photo, seenBy)}>
      {#if saving.includes(photo.id)}
        <span class="saving" role="status" aria-label={t('trip.saving')}></span>
      {/if}
      {#if run !== null}
        <span class="run">
          <span class="run-title" title={run.title}>{run.title}</span>
          {#if owner}
            <button type="button" class="add" title={t('trip.addInto', { run: run.title })} aria-label={t('trip.addInto', { run: run.title })} onclick={() => addTo(run.entryId, run.title)}>
              <ToolGlyph tool="add" />
            </button>
          {/if}
        </span>
      {/if}
      <a href={photoUrl(photo.id, 'large')} onclick={event => onview(event, at, wallOrder)}>
        <img src={photoUrl(photo.id, 'thumb')} alt={photo.caption ?? ''} loading="lazy" width={size.width} height={size.height} />
      </a>
      {#if photo.caption}
        <figcaption>{photo.caption}</figcaption>
      {/if}
      {#if owner && photo.editable !== false}
        <!-- A disc in the corner for who sees it, opening onto the three choices. Saves as soon as one's picked -->
        <form method="POST" action="?/photoVisibility" class="seen" use:enhance={() => async ({ update }) => update({ reset: false })}>
          <input type="hidden" name="id" value={photo.id} />
          <VisibilityMenu value={photo.visibility ?? null} />
        </form>
      {/if}
    </figure>
    <span class="tip" data-tip={at} aria-hidden="true"></span>
    </div>
  {/snippet}

  <!-- The strings' canvas goes in first, under the prints -->
  <!-- A print picks up and moves to another spot, onto another entry's run too, and photos dragged in off the
       computer go in where they're dropped -->
  <div class="wall" style:--stamp={color} {@attach strung(strings)}>
    <div class="photos" class:short class:grouped style:--track={short
      ? `${track}px`
      : undefined} {@attach countColumns} {@attach sortable({
        group: 'trip-photos',
        key: 'wall',
        disabled: !owner,
        ondrop: dropped,
        onfiles: filesDropped,
      })}>
      {#each prints as { photo, title, entryId }, at (photo.id)}
        {@render print(photo, at, title === null
          ? null
          : { title, entryId })}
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
  @use 'styles/type';

  // The same strip either side as the map's
  .gallery {
    margin-inline: clamp(0rem, 4vw - 1rem, 2rem);
  }

  // The strings run behind the prints
  .wall {
    position: relative;
    isolation: isolate;
  }

  .photos {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
    gap: 1.5rem 1.25rem;
    // Each print as tall as its own photo, so a landscape one next to a portrait doesn't sit in a stretched frame
    align-items: start;
    // Room for the first row's leans
    padding-top: 0.5rem;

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

  .hang {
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

    @include type.label;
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

  .head {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 0.6rem;
    align-items: center;
    margin-block-end: 0.5em;

    h2 {
      margin: 0;
    }

    :global(.filter) {
      margin: 0 0 0 auto;
    }
  }

  // A print whose save is still out: a small turning ring in its corner
  .saving {
    position: absolute;
    top: 0.85rem;
    left: 0.85rem;
    z-index: 3;
    width: 1.1rem;
    height: 1.1rem;
    border: 2px solid var(--paper-light);
    border-top-color: var(--stamp);
    border-radius: 50%;
    box-shadow: 0 0 0 1px rgb(0 0 0 / 15%);
    animation: turn 0.8s linear infinite;
  }

  @keyframes turn {
    to {
      rotate: 1turn;
    }
  }

  // Changed to someone the filter doesn't show: off the string, its gap kept, until the filter's picked again
  figure.off {
    opacity: 0.35;
    filter: grayscale(1);
    translate: var(--x) calc(var(--y) + 1.25rem);
    rotate: calc(var(--lean) + 4deg);
    transition: opacity 0.3s, translate 0.4s, rotate 0.4s, filter 0.3s;
  }

  .adding {
    max-width: 32rem;
    margin: 0 0 1.5rem;
  }

  .into {
    margin: 0;

    @include type.label;
  }

  .run {
    position: absolute;
    bottom: calc(100% + 0.5rem);
    left: 0;
    display: flex;
    gap: 0.3rem;
    align-items: center;
    max-width: calc(100% + 1rem);
  }

  .run-title {
    overflow: hidden;

    @include type.eyebrow;

    text-overflow: ellipsis;
    white-space: nowrap;
  }

  // A small + after the run's title, for photos that go on that entry
  .add {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 1.3rem;
    height: 1.3rem;
    padding: 0;
    border: 1px dashed var(--line);
    border-radius: 50%;
    background: var(--paper);
    color: var(--ink-soft);

    // More to hit than there is to see
    @media (pointer: coarse) {
      position: relative;

      &::after {
        content: '';
        position: absolute;
        inset: -0.6rem;
      }
    }

    &:hover,
    &:focus-visible {
      border-style: solid;
      color: var(--ink);
    }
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

  // Where the string meets the print, a point that stays put as the print turns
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

    @include type.control;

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

  // ── Packed, on a phone ──

  // Three across and all the same square, so a landscape print never leaves a hole beside a portrait. The viewer shows
  // the whole photo with its caption. Only a row that starts an entry's run keeps room above it for the title
  @media (width < 40rem) {
    .photos,
    .photos.grouped {
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 0.6rem 0.5rem;
      align-items: end;
      padding-top: 0.25rem;
    }

    .photos.short {
      grid-template-columns: repeat(auto-fit, var(--track));
    }

    .hang:has(.starts) {
      margin-top: 1.9rem;
    }

    figure {
      padding: 0.25rem 0.25rem 0;
    }

    figure:not(:has(figcaption)),
    figure:has(figcaption) {
      padding-bottom: 0.25rem;
    }

    figcaption {
      display: none;
    }

    figure img {
      aspect-ratio: 1;
      object-fit: cover;
    }

    // Closer together they can't swing as far. The tip moves with its print, or the string would miss it
    figure,
    .tip {
      translate: calc(var(--x) * 0.3) calc(var(--y) * 0.3);
    }

    figure {
      rotate: calc(var(--lean) * 0.4);
    }

    figure.starts::before {
      top: -1.5rem;
      left: -0.3rem;
    }

    .run {
      bottom: calc(100% + 0.3rem);
      max-width: 100%;
    }

    .seen {
      top: 0.4rem;
      right: 0.4rem;
    }

    .saving {
      top: 0.45rem;
      left: 0.45rem;
    }
  }
</style>
