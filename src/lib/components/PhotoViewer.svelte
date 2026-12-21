<script lang="ts">
  import type { SubmitFunction } from '$app/forms'
  import type { PhotoExif } from '#lib/exif.ts'
  import { enhance } from '$app/forms'
  import { cubicIn, cubicOut } from 'svelte/easing'
  import { act } from '#lib/act.ts'
  import PhotoDetails from '#lib/components/form/PhotoDetails.svelte'
  import ToolGlyph from '#lib/components/ToolGlyph.svelte'
  import VisibilityGlyph from '#lib/components/VisibilityGlyph.svelte'
  import { cameraName, coordinatesText, mapLink, settingsText, sizeText, takenText } from '#lib/exif.ts'
  import { useI18n } from '#lib/i18n/context.ts'
  import { photoUrl, stackPrint } from '#lib/photos.ts'
  import { failureText } from '#lib/toast.svelte.ts'
  import { PHOTO_VISIBILITIES } from '#lib/visibility.ts'

  interface Shot {
    id: number
    caption: string | null
    stopName: string | null
    takenAt: string | null
    exif?: PhotoExif | null
    width: number
    height: number
    stopId?: number | null
    entryId?: number | null
    visibility?: string | null
    // False for a photo someone else put up, which stays read-only
    editable?: boolean
    // Who put it up when it wasn't the trip's owner. A null name is someone with none on file
    by?: { name: string | null } | null
  }

  interface Props {
    photos: Shot[]
    /** The photo on show, null while the viewer is shut */
    index: number | null
    /** Turns the back of the print into a form for its caption, stop, entry, who sees it and what the camera said */
    owner?: boolean
    stops?: readonly { id: number, name: string }[]
    entries?: readonly { id: number, title: string | null, date: string }[]
  }

  let { photos, index = $bindable(), owner = false, stops = [], entries = [] }: Props = $props()
  const i18n = useI18n()
  const { t, formatDate } = i18n

  // The print on top and two under it, enough for their corners to show
  const DEPTH = 3
  // How far a print has to be pulled, in px, or how fast it has to be flicked, in px per ms, before letting go of it
  // turns the page. A flick still has to cover MIN_FLICK, so a shaky tap doesn't count
  const THROW = 90
  const FLICK = 0.5
  const MIN_FLICK = 30
  // Pulled down this far, the print goes back in the box and the viewer shuts
  const CLOSE = 120

  let dialog: HTMLDialogElement | undefined = $state()
  let drag: { x: number, y: number } | null = $state(null)
  let grip: { x: number, y: number, at: number } | null = null

  // The top print turned over to read what's written on its back. Any step puts it face up again
  let turned = $state(false)
  let saved = $state(false)
  let failure: string | null = $state(null)

  // A tap that barely moves turns the print over, anything longer is a drag
  const TAP_DISTANCE = 6
  const TAP_TIME = 400

  const photo = $derived(index === null
    ? null
    : photos[index] ?? null)

  const stack = $derived.by(() => {
    const at = index
    if (at === null)
      return []

    return Array.from({
      length: Math.min(DEPTH, photos.length),
    }, (_, depth) => {
      const shot = photos[(at + depth) % photos.length]
      return {
        shot,
        depth,
        print: stackPrint(shot.id, depth),
      }
    })
  })

  // Where and when, the two things a thumbnail has no room for
  const details = $derived(photo
    ? [
        photo.stopName,
        photo.takenAt && formatDate(photo.takenAt),
        photo.by && t('viewer.by', { name: photo.by.name ?? t('trip.someone') }),
      ].filter(Boolean).join(', ')
    : '')

  interface Fact {
    label: string
    text: string
    href?: string
  }

  // A photo lab's label for the back of the print: when to the minute, the exact spot, and what took it how
  function facts(shot: Shot): Fact[] {
    const exif = shot.exif ?? {}
    const where = exif.lat !== undefined && exif.lng !== undefined
      ? {
          label: t('viewer.lab.where'),
          text: [
            coordinatesText(exif.lat, exif.lng),
            exif.altitude !== undefined && `${Math.round(exif.altitude)} m`,
          ].filter(Boolean).join(', '),
          href: mapLink(exif.lat, exif.lng),
        }
      : null

    return [
      shot.takenAt && {
        label: t('viewer.lab.taken'),
        text: takenText(i18n.locale, shot.takenAt, exif.offset),
      },
      where,
      {
        label: t('viewer.lab.camera'),
        text: cameraName(exif),
      },
      {
        label: t('viewer.lab.lens'),
        text: exif.lens,
      },
      {
        label: t('viewer.lab.settings'),
        text: settingsText(exif),
      },
      {
        label: t('viewer.lab.file'),
        text: sizeText(exif),
      },
    ].filter((fact): fact is Fact => Boolean(fact && fact.text))
  }

  $effect(() => {
    if (photo && !dialog?.open)
      dialog?.showModal()
    else if (!photo && dialog?.open)
      dialog.close()
  })

  // The stack already loads the three on show. The next one up and the two before it get fetched and decoded ahead,
  // so a step either way lands on a print that's ready. Held here so the browser keeps them, and let go once they
  // drift out of reach, or a long trip would keep every photo it showed decoded in memory
  let ahead = new Map<number, HTMLImageElement>()

  function fetchAhead(id: number) {
    const image = new Image()
    image.src = photoUrl(id, 'large')
    image.decode().catch(() => {})
    return image
  }

  $effect(() => {
    const at = index
    const near = at === null
      ? []
      : [DEPTH, -1, -2].map(by => photos[(at + by + photos.length * 3) % photos.length].id)

    ahead = new Map(near.map(id => [id, ahead.get(id) ?? fetchAhead(id)]))
  })

  function step(by: number) {
    turned = false
    saved = false
    failure = null
    if (index !== null)
      index = (index + by + photos.length) % photos.length
  }

  // The strip of every photo beside the stack. It keeps the one on show in its middle, jumping there the first time
  // it opens and gliding after that
  let strip: HTMLOListElement | undefined = $state()

  $effect(() => {
    const at = index
    const list = strip
    const item = at === null
      ? undefined
      : list?.children[at]
    if (!list || !(item instanceof HTMLElement))
      return

    // Worked out by hand, since scrollIntoView would also scroll the dialog under the strip
    list.scrollTo({
      top: item.offsetTop - (list.clientHeight - item.offsetHeight) / 2,
      left: item.offsetLeft - (list.clientWidth - item.offsetWidth) / 2,
      behavior: list.dataset.placed && !stillness()
        ? 'smooth'
        : 'instant',
    })
    list.dataset.placed = 'true'
  })

  // Stays on the back after saving, with the page's data reloaded under it so the front shows the new caption
  const save: SubmitFunction = () => async ({ result, update }) => {
    await update({ reset: false })
    saved = result.type === 'success'
    if (result.type === 'failure')
      failure = String(result.data?.error ?? '')
    else if (result.type === 'error')
      failure = String(result.error?.message ?? result.error ?? '')
    else
      failure = null
  }

  // Gone for good, so it asks first. The stack closes up on the next photo, or shuts once the last one's gone
  const remove: SubmitFunction = ({ cancel }) => {
    // eslint-disable-next-line no-alert -- a native prompt is enough to guard one delete
    if (!confirm(t('viewer.confirmDelete'))) {
      cancel()
      return
    }

    return async ({ result, update }) => {
      await update({ reset: false })
      if (result.type === 'failure') {
        failure = String(result.data?.error ?? '')
        return
      }
      if (result.type !== 'success')
        return

      closeUp()
    }
  }

  // The stack closes up on the next photo once one's gone, or shuts once the last one has
  function closeUp() {
    turned = false
    if (!photos.length)
      index = null
    else if (index !== null && index >= photos.length)
      index = photos.length - 1
  }

  // ── The bar under the stack, and its keys ──

  // Whether the photo on show is mine to change from the bar
  const tending = $derived(owner && photo !== null && photo.editable !== false)
  const SEEN = ['', ...PHOTO_VISIBILITIES]
  const seenLabel = (choice: string) => t(`admin.trips.photoVisibility.${(choice || 'all') as 'all' | typeof PHOTO_VISIBILITIES[number]}`)
  let seenOpen = $state(false)
  let seenButton = $state<HTMLButtonElement>()
  // What went wrong with the last thing done from the bar, shown beside it
  let barNote = $state<string | null>(null)

  async function setSeen(choice: string) {
    // The choice clicked goes with the menu, and the keys only reach the viewer while something in it has focus
    if (seenOpen)
      seenButton?.focus()
    seenOpen = false
    const shot = photo
    if (!shot || !tending || (shot.visibility ?? '') === choice)
      return

    const result = await act('?/photoVisibility', { id: shot.id, visibility: choice })
    barNote = result.type === 'success'
      ? null
      : failureText(result, i18n.t)
  }

  async function deleteShown() {
    const shot = photo
    if (!shot || !tending)
      return

    // eslint-disable-next-line no-alert -- a native prompt is enough to guard one delete
    if (!confirm(t('viewer.confirmDelete')))
      return

    const result = await act('?/deletePhoto', { id: shot.id })
    if (result.type !== 'success') {
      barNote = failureText(result, i18n.t)
      return
    }

    barNote = null
    closeUp()
  }

  function onkeydown(event: KeyboardEvent) {
    // Arrows move the cursor while writing on the back, not the stack
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement)
      return

    // Escape shuts the menu first, and only then the viewer
    if (event.key === 'Escape' && seenOpen) {
      event.preventDefault()
      seenOpen = false
      seenButton?.focus()
      return
    }

    // X deletes, and so do Delete and Backspace. V opens who sees it, and 1 to 3 pick from it while it's open, so a
    // change always takes two presses and needs no confirm
    if (tending && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const choice = ['1', '2', '3'].indexOf(event.key)
      if (event.key === 'x' || event.key === 'X' || event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault()
        void deleteShown()
        return
      }
      if (event.key === 'v' || event.key === 'V') {
        seenOpen = !seenOpen
        return
      }
      if (choice >= 0 && seenOpen) {
        void setSeen(SEEN[choice])
        return
      }
    }

    if (event.key === 'ArrowLeft')
      step(-1)
    else if (event.key === 'ArrowRight')
      step(1)
  }

  // The dialog covers the whole screen, so a click that lands on it and not on something inside it is a click on the table around the photo
  function onclick(event: MouseEvent) {
    if (event.target === dialog)
      index = null
  }

  // Turned over it stays put, so the back can be read and written on
  function grab(event: PointerEvent) {
    if (event.button !== 0 || turned)
      return

    // Captured, so the print keeps following when the pointer runs off it
    const print = event.currentTarget as Element
    print.setPointerCapture(event.pointerId)
    grip = { x: event.clientX, y: event.clientY, at: event.timeStamp }
    drag = { x: 0, y: 0 }
  }

  // Free to go left, where the next print is, and down, where the box is. The other ways it gives a little and pulls back
  function pull(event: PointerEvent) {
    if (!grip)
      return

    const x = event.clientX - grip.x
    const y = event.clientY - grip.y
    const free = photos.length > 1 && x < 0

    drag = {
      x: free
        ? x
        : x * 0.4,
      y: y > 0
        ? y
        : y * 0.3,
    }
  }

  function release(event: PointerEvent) {
    if (!grip)
      return

    const x = event.clientX - grip.x
    const y = event.clientY - grip.y
    const speed = Math.abs(x) / Math.max(event.timeStamp - grip.at, 1)
    const sideways = Math.abs(x) > Math.abs(y)
    const tapped = Math.abs(x) < TAP_DISTANCE && Math.abs(y) < TAP_DISTANCE && event.timeStamp - grip.at < TAP_TIME
    grip = null
    drag = null

    if (tapped) {
      turned = true
    }
    else if (y > CLOSE && !sideways) {
      index = null
    }
    else if (photos.length > 1 && sideways && (Math.abs(x) > THROW || (speed > FLICK && Math.abs(x) > MIN_FLICK))) {
      step(x < 0
        ? 1
        : -1)
    }
  }

  function letGo() {
    grip = null
    drag = null
  }

  function stillness() {
    return matchMedia('(prefers-reduced-motion: reduce)').matches
  }

  // The top print leaves to the left and a step back brings it in from there, so the ones already seen keep to one
  // side. A print turning up or going under the stack just fades
  function toss(_: Element, { top, leaving }: { top: boolean, leaving: boolean }) {
    if (stillness())
      return { duration: 0 }

    return top
      ? {
          duration: 360,
          easing: leaving
            ? cubicIn
            : cubicOut,
          // A print on its way out keeps the top's z-index, and so does the one taking its place, which comes later in
          // the page and would paint over it. Leaving, it flies above the whole stack
          css: (_t: number, u: number) => `${leaving
            ? `z-index: ${DEPTH + 1}; `
            : ''}transform: translate(${-u * 110}vw, ${u * 4}rem) rotate(${-u * 28}deg)`,
        }
      : {
          duration: 220,
          css: (t: number) => `opacity: ${t}`,
        }
  }
</script>

<dialog
  bind:this={dialog}
  class:filmstrip={photos.length > 1}
  aria-label={t('trip.photos')}
  onclose={() => {
    index = null
    turned = false
  }}
  {onkeydown}
  {onclick}
>
  {#if photo && index !== null}
    <button type="button" class="round close" aria-label={t('viewer.close')} title={t('viewer.close')} onclick={() => index = null}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </button>

    <div class="stack">
      {#each stack as { shot, depth, print } (shot.id)}
        {@const top = depth === 0}
        {@const held = top
          ? drag
          : null}
        <figure
          class="print"
          class:top
          class:held={held !== null}
          class:turned={top && turned}
          style:z-index={DEPTH - depth}
          style:translate={held
            ? `${held.x}px ${held.y}px`
            : `${print.x}rem ${print.y}rem`}
          style:rotate="{held
            ? print.rotate + held.x / 18
            : print.rotate}deg"
          aria-hidden={!top || undefined}
          inert={!top}
          in:toss={{ top, leaving: false }}
          out:toss={{ top, leaving: true }}
          onpointerdown={top
            ? grab
            : undefined}
          onpointermove={top
            ? pull
            : undefined}
          onpointerup={top
            ? release
            : undefined}
          onpointercancel={top
            ? letGo
            : undefined}
        >
          <img
            src={photoUrl(shot.id, 'large')}
            alt={top
              ? shot.caption ?? ''
              : ''}
            width={shot.width}
            height={shot.height}
            style:--width="{shot.width}px"
            style:--ratio={shot.width / shot.height}
            style:--thumb="url({photoUrl(shot.id, 'thumb')})"
            draggable="false"
          />
          {#if top && (shot.caption || details)}
            <figcaption>
              {#if shot.caption}
                <span>{shot.caption}</span>
              {/if}
              {#if details}
                <span class="details">{details}</span>
              {/if}
            </figcaption>
          {/if}
          {#if top}
            <!-- What's written on the back. Out of reach until it's turned over, so tabbing never lands in it unseen -->
            {@const lab = facts(shot)}
            <div class="back" inert={!turned}>
              <button type="button" class="turn-back" aria-label={t('viewer.turnBack')} title={t('viewer.turnBack')} onclick={() => turned = false}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
              {#if details}
                <p class="where">{details}</p>
              {/if}
              {#if owner && shot.editable !== false}
                <form method="POST" action="?/updatePhoto" use:enhance={save}>
                  <input type="hidden" name="id" value={shot.id} />
                  <label>
                    {t('admin.trips.fields.caption')}
                    <textarea name="caption" rows="2" value={shot.caption ?? ''}></textarea>
                  </label>
                  <div class="selects">
                    <label>
                      {t('admin.trips.fields.stop')}
                      <select name="stopId">
                        <option value="" selected={!shot.stopId}>{t('admin.trips.noStop')}</option>
                        {#each stops as stop (stop.id)}
                          <option value={stop.id} selected={shot.stopId === stop.id}>{stop.name}</option>
                        {/each}
                      </select>
                    </label>
                    <label>
                      {t('admin.trips.fields.photoEntry')}
                      <select name="entryId">
                        <option value="" selected={!shot.entryId}>{t('admin.trips.noEntry')}</option>
                        {#each entries as entry (entry.id)}
                          <option value={entry.id} selected={shot.entryId === entry.id}>{entry.title ?? formatDate(entry.date)}</option>
                        {/each}
                      </select>
                    </label>
                    <label>
                      {t('admin.trips.fields.photoVisibility')}
                      <select name="visibility">
                        <option value="" selected={!shot.visibility}>{t('admin.trips.photoVisibility.all')}</option>
                        {#each PHOTO_VISIBILITIES as visibility (visibility)}
                          <option value={visibility} selected={shot.visibility === visibility}>{t(`admin.trips.photoVisibility.${visibility}`)}</option>
                        {/each}
                      </select>
                    </label>
                  </div>
                  <PhotoDetails photo={shot} />
                  <p class="save">
                    <button type="submit">{t('trip.save')}</button>
                    {#if saved}
                      <span role="status">{t('admin.trips.saved')}</span>
                    {:else if failure}
                      <span role="alert">{failure}</span>
                    {/if}
                    <!-- Belongs to the delete form below, so it can sit at the end of this row -->
                    <button type="submit" form="delete-photo-{shot.id}" class="glyph-button remove" title={t('viewer.delete')} aria-label={t('viewer.delete')}>
                      <ToolGlyph tool="trash" />
                    </button>
                  </p>
                </form>
                <form method="POST" action="?/deletePhoto" id="delete-photo-{shot.id}" class="detached" use:enhance={remove}>
                  <input type="hidden" name="id" value={shot.id} />
                </form>
              {:else if shot.caption}
                <p class="written">{shot.caption}</p>
              {:else if !details && !lab.length}
                <p class="blank">{t('viewer.blank')}</p>
              {/if}
              {#if lab.length}
                <section class="lab" aria-label={t('viewer.lab.title')}>
                  <p class="lab-title">{t('viewer.lab.title')}</p>
                  <dl>
                    {#each lab as fact (fact.label)}
                      <dt>{fact.label}</dt>
                      <dd>
                        {#if fact.href}
                          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- off the site, to a map of the spot -->
                          <a href={fact.href} target="_blank" rel="noopener noreferrer" title={t('viewer.lab.openMap')}>{fact.text}</a>
                        {:else}
                          {fact.text}
                        {/if}
                      </dd>
                    {/each}
                  </dl>
                </section>
              {/if}
            </div>
          {/if}
        </figure>
      {/each}
    </div>

    <!-- Every photo as a small print, the one on show pulled out toward the stack. Loaded as they scroll into view -->
    {#if photos.length > 1}
      <ol class="strip plain-list" aria-label={t('viewer.strip')} bind:this={strip}>
        {#each photos as shot, at (shot.id)}
          <li>
            <button
              type="button"
              class="mini"
              class:current={at === index}
              aria-current={at === index}
              aria-label={shot.caption ?? t('viewer.count', { n: at + 1, total: photos.length })}
              style:--tilt="{(shot.id % 5 - 2) * 0.9}deg"
              onclick={() => step(at - (index ?? at))}
            >
              <img src={photoUrl(shot.id, 'thumb')} alt="" loading="lazy" />
            </button>
          </li>
        {/each}
      </ol>
    {/if}

    <nav>
      {#if photos.length > 1}
        <button type="button" class="round" aria-label={t('viewer.previous')} title={t('viewer.previous')} onclick={() => step(-1)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </button>
        <span class="count">{t('viewer.count', { n: index + 1, total: photos.length })}</span>
        <button type="button" class="round" aria-label={t('viewer.next')} title={t('viewer.next')} onclick={() => step(1)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M9 5l7 7-7 7" />
          </svg>
        </button>
      {/if}
      {#if tending && photo}
        <!-- Who sees it, on three choices that open above. The same with V, or 1 to 3 straight away -->
        <div class="seen-at">
          <button type="button" class="round" class:held={Boolean(photo.visibility)} bind:this={seenButton} aria-expanded={seenOpen} aria-haspopup="menu" title="{t('viewer.seenBy')}: {seenLabel(photo.visibility ?? '')}" aria-label={t('viewer.seenBy')} onclick={() => seenOpen = !seenOpen}>
            <VisibilityGlyph choice={photo.visibility ?? null} size={18} />
          </button>
          {#if seenOpen}
            <div class="seen-menu" role="menu">
              {#each SEEN as choice, at (choice)}
                <button type="button" role="menuitemradio" aria-checked={(photo.visibility ?? '') === choice} onclick={() => setSeen(choice)}>
                  <VisibilityGlyph {choice} />
                  <span>{seenLabel(choice)}</span>
                  <kbd>{at + 1}</kbd>
                </button>
              {/each}
            </div>
          {/if}
        </div>
        <button type="button" class="round danger" title={t('viewer.delete')} aria-label={t('viewer.delete')} onclick={deleteShown}>
          <ToolGlyph tool="trash" />
        </button>
      {/if}
      <button
        type="button"
        class="round turn"
        aria-pressed={turned}
        aria-label={t('viewer.turnOver')}
        title={turned
          ? t('viewer.turnBack')
          : t('viewer.turnOver')}
        onclick={() => turned = !turned}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M3 12a9 9 0 0 1 15.5-6.2L21 8" />
          <path d="M21 3v5h-5" />
          <path d="M21 12a9 9 0 0 1-15.5 6.2L3 16" />
          <path d="M3 21v-5h5" />
        </svg>
      </button>
      {#if barNote}
        <p class="bar-note" role="alert">{barNote}</p>
      {/if}
    </nav>
  {/if}
</dialog>

<style lang="scss">
  @use 'styles/type';

  dialog {
    width: 100vw;
    max-width: none;
    height: 100dvh;
    max-height: none;
    // Room the strip of every photo takes: a row under the stack on a phone, a column down the left on a wider screen.
    // The column's width is kept clear on both sides, so the print stays in the middle of the screen
    --strip: 0rem;
    --side: 0rem;

    margin: 0;
    padding: 1.5rem calc(1rem + var(--side)) 1rem;
    border: 0;
    background: transparent;
    overflow: hidden;

    &[open] {
      display: grid;
      grid-template-rows: minmax(0, 1fr) auto;
      gap: 1rem;
      justify-items: center;
    }

    &.filmstrip {
      --strip: 4.75rem;

      &[open] {
        grid-template-rows: minmax(0, 1fr) auto auto;
      }
    }

    @media (min-width: 48rem) {
      &.filmstrip {
        --strip: 0rem;
        --side: 6.5rem;
      }
    }

    // The page stays where it was, just out of focus and turned down, with the corners falling off into the dark
    &::backdrop {
      background:
        radial-gradient(ellipse at 50% 45%, transparent 35%, rgb(0 0 0 / 35%)),
        rgb(0 0 0 / 55%);
      backdrop-filter: blur(12px) saturate(0.8);
    }
  }

  // Every print shares the one spot and is pushed off it, so the stack is as big as the print on top
  .stack {
    display: grid;
    place-items: center;
    align-self: center;
    max-width: 100%;
    min-height: 0;
    perspective: 2400px;
  }

  // The same print as the thumbnails, just held up closer. It wraps the photo, so a portrait shot doesn't sit in a landscape frame
  .print {
    grid-area: 1 / 1;
    width: fit-content;
    max-width: 100%;
    margin: 0;
    padding: 0.6rem 0.6rem 1.4rem;
    border: 1px solid var(--line);
    background-color: var(--paper-light);
    background-image: linear-gradient(color-mix(in srgb, var(--paper-light) 60%, transparent), color-mix(in srgb, var(--paper-light) 60%, transparent)), var(--grain-paper);
    background-size: auto, 512px;
    background-blend-mode: normal, var(--grain-blend);
    box-shadow: var(--shadow);
    transition: translate 280ms cubic-bezier(0.2, 0.8, 0.3, 1), rotate 280ms cubic-bezier(0.2, 0.8, 0.3, 1), filter 280ms ease-out, transform 560ms cubic-bezier(0.3, 0.7, 0.2, 1);
    transform-style: preserve-3d;
    user-select: none;

    // Face down, the photo and its caption are hidden and the back shows through
    > img,
    > figcaption {
      backface-visibility: hidden;
    }

    &:not(.top) {
      filter: brightness(0.88);
    }

    &:has(figcaption) {
      padding-bottom: 0;
    }
  }

  // Picked up to be looked at. Pinching still zooms, every other touch moves the print
  .top {
    position: relative;
    touch-action: pinch-zoom;
    cursor: grab;

    // A strip of tape across the top edge, the way a print gets stuck in a journal
    &::before {
      content: '';
      position: absolute;
      top: -0.75rem;
      left: 50%;
      width: min(6rem, 30%);
      height: 1.5rem;
      translate: -50% 0;
      rotate: -3deg;
      background-color: color-mix(in srgb, var(--gold) 35%, var(--paper-light));
      background-image: var(--grain-kraft);
      background-size: 256px;
      background-blend-mode: var(--grain-blend);
      opacity: 0.85;
      box-shadow: 0 1px 2px rgb(0 0 0 / 15%);
      pointer-events: none;
    }
  }

  .turned {
    transform: rotateY(180deg);
    cursor: auto;
  }

  // The back of an old print: plain paper with ruled lines, written on in typewriter ink. Turned the other way from the
  // front and lifted a hair off it, so it only shows once the print is face down
  .back {
    position: absolute;
    inset: 0;
    display: grid;
    align-content: start;
    gap: 0.6rem;
    padding: 1.1rem 1.25rem 1rem;
    overflow: auto;
    background-color: color-mix(in srgb, var(--paper) 80%, var(--paper-deep));
    background-image:
      repeating-linear-gradient(transparent 0 1.75rem, color-mix(in srgb, var(--line) 70%, transparent) 1.75rem calc(1.75rem + 1px)),
      var(--grain-paper);
    background-size: auto, 512px;
    background-blend-mode: normal, var(--grain-blend);
    color: var(--ink);
    font-family: var(--font-type);
    font-size: 0.9rem;
    line-height: 1.75rem;
    transform: rotateY(180deg) translateZ(1px);
    backface-visibility: hidden;
    touch-action: pan-y;
    user-select: text;

    p {
      margin: 0;
    }

    .where {
      padding-right: 2.5rem;
      color: var(--sepia);
    }

    .written {
      font-size: 1.05rem;
    }

    .blank {
      color: var(--ink-soft);
      font-style: italic;
    }

    // Rubber-stamped by the lab in a box of its own, on the back of every print it develops
    .lab {
      margin-top: 0.5rem;
      padding: 0.35rem 0.75rem 0.5rem;
      border: 1.5px solid color-mix(in srgb, var(--sepia) 55%, transparent);
      border-radius: 4px;
      color: var(--sepia);
      font-size: 0.78rem;
      line-height: 1.35;
      rotate: -0.4deg;
    }

    .lab-title {
      margin-bottom: 0.35rem;
      font-size: 0.7rem;
      letter-spacing: 0.12em;
      text-transform: uppercase;
    }

    dl {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 0.25rem 0.75rem;
      margin: 0;
    }

    dt {
      opacity: 0.75;
    }

    dd {
      margin: 0;
      color: var(--ink);
      overflow-wrap: anywhere;

      a {
        color: inherit;
      }
    }

    form {
      display: grid;
      gap: 0.5rem;
    }

    label {
      display: grid;
      color: var(--sepia);
      font-size: 0.75rem;
      line-height: 1.3;
    }

    // Written straight onto the paper: no boxes, just a dashed line to write along
    textarea,
    select {
      width: 100%;
      min-height: 0;
      padding: 0.2rem 0;
      border: 0;
      border-bottom: 1px dashed var(--ink-soft);
      border-radius: 0;
      background-color: transparent;
      box-shadow: none;
      color: var(--ink);
      font-family: inherit;
      font-size: 0.9rem;
    }

    // Room for the chevron the select draws at its end
    select {
      padding-right: 1.4rem;
      background-position: calc(100% - 0.65rem) 52%, calc(100% - 0.35rem) 52%;
    }

    textarea {
      resize: vertical;
    }

    // The fold for where and when comes from the shared form pieces, which box their fields. On the back of a print
    // they're written on the paper like the rest
    form :global(input[type='number']),
    form :global(input[type='datetime-local']) {
      width: 100%;
      min-height: 0;
      padding: 0.2rem 0;
      border: 0;
      border-bottom: 1px dashed var(--ink-soft);
      border-radius: 0;
      background: transparent;
      box-shadow: none;
      color: var(--ink);
      font-family: inherit;
      font-size: 0.9rem;
    }

    form :global(.where .slip > label) {
      padding: 0 0.4rem 0 0;
      border: 0;
      background: none;
      color: var(--sepia);
    }

    form :global(legend),
    form :global(.more label) {
      color: var(--sepia);
      font-size: 0.75rem;
    }

    // Its button sits in the row above, so the form itself takes no room
    .detached {
      display: none;
    }

    // Stop, entry and who sees it side by side where the print is wide enough
    .selects {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 9.5rem), 1fr));
      gap: 0.5rem 1rem;
    }

    // Save and how it went on the left, the delete at the far end, well away from it
    .save {
      display: flex;
      gap: 0.75rem;
      align-items: center;
      margin-top: 0.25rem;
      font-size: 0.8rem;
    }

    .save > button:first-child {
      padding: 0.3rem 0.9rem;
      font-size: 0.85rem;
    }

    button[type='submit'] {
      background: var(--paper-light);
      color: var(--ink);
    }

    .remove {
      margin-left: auto;
      color: var(--error);

      &:hover:not(:disabled) {
        border-color: var(--error);
        background: var(--error);
        color: var(--paper-light);
      }
    }
  }

  .turn-back {
    position: absolute;
    top: 0.6rem;
    right: 0.6rem;
    display: grid;
    place-items: center;
    width: 2rem;
    height: 2rem;
    padding: 0;
    border-radius: 50%;
    background: var(--paper-light);
    color: var(--ink);
    box-shadow: inset 0 0 0 1px var(--line);
  }

  .turn[aria-pressed='true'] {
    background: var(--ink);
    color: var(--paper-light);
  }

  // In the hand it follows the pointer straight away, and only eases when it's let go
  .held {
    transition: none;
    cursor: grabbing;
  }

  // Sized from the stored dimensions, so the print has its full shape before the file arrives and the thumbnail the
  // gallery already loaded fills it in the meantime. Never past its own width, never taller than the room left by the
  // frame, the caption and the buttons, and never wider than the screen less the padding and the frame
  img {
    display: block;
    width: min(var(--width), calc((100dvh - 12rem - var(--strip)) * var(--ratio)), calc(100vw - 3.25rem - 2 * var(--side)));
    max-width: none;
    height: auto;
    aspect-ratio: var(--ratio);
    background: center / cover no-repeat var(--thumb);
    pointer-events: none;
  }

  // Zero wide with a full minimum, so a long caption wraps under the photo and never stretches the frame
  figcaption {
    display: grid;
    gap: 0.1rem;
    width: 0;
    min-width: 100%;
    padding: 0.55rem 0.1rem 0.7rem;

    @include type.label;
    line-height: 1.35;
    color: inherit;
  }

  .details {
    @include type.label;
  }

  nav {
    display: flex;
    gap: 1rem;
    align-items: center;
    justify-content: center;
  }

  .count {
    min-width: 5.5rem;
    color: var(--cream);

    @include type.chip;

    text-align: center;
  }

  // Paper buttons, round like the stamp on the sign-in card
  .round {
    display: grid;
    place-items: center;
    width: 2.75rem;
    height: 2.75rem;
    padding: 0;
    border-radius: 50%;
    background: var(--paper-light);
    color: var(--ink);
    box-shadow: inset 0 0 0 3px var(--paper-light), inset 0 0 0 4px var(--line), var(--shadow);
  }

  .round :global(.tool-glyph) {
    width: 1.1rem;
    height: 1.1rem;
  }

  // Held back from some readers, so the eye says so before it's opened
  .round.held {
    color: var(--stamp);
  }

  .round.danger:hover {
    color: var(--error);
  }

  .seen-at {
    position: relative;
  }

  .seen-menu {
    position: absolute;
    bottom: calc(100% + 0.6rem);
    left: 50%;
    z-index: 5;
    display: grid;
    min-width: 18rem;
    padding: 0.3rem;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--paper-light);
    box-shadow: var(--shadow);
    translate: -50% 0;

    button {
      display: flex;
      gap: 0.6rem;
      align-items: center;
      padding: 0.45rem 0.6rem;
      border: 0;
      border-radius: 2px;
      background: none;
      color: var(--ink);
      text-align: left;

      @include type.control-small;

      &:hover,
      &:focus-visible {
        background: var(--paper);
      }

      &[aria-checked='true'] {
        background: var(--ink);
        color: var(--paper);
      }
    }

    span {
      flex: 1;
    }

    kbd {
      opacity: 0.6;
      font-family: inherit;
    }
  }

  .bar-note {
    margin: 0;
    color: var(--cream);

    @include type.label;
  }

  .close {
    position: fixed;
    top: 1rem;
    right: 1rem;
    z-index: 10;
  }

  // A row of small prints under the stack, scrolled sideways. Its ends fade out, so it reads as going on past them.
  // Positioned, so it's what each print's offsetTop and offsetLeft measure from
  .strip {
    position: relative;
    display: flex;
    gap: 0.6rem;
    width: 100%;
    max-width: 40rem;
    padding: 0.4rem 1.5rem;
    overflow: auto hidden;
    scrollbar-width: none;
    mask-image: linear-gradient(90deg, transparent, #000 1.5rem, #000 calc(100% - 1.5rem), transparent);
  }

  .mini {
    display: block;
    flex: none;
    width: 3.6rem;
    padding: 0.15rem 0.15rem 0.4rem;
    border: 0;
    border-radius: 0;
    background: var(--paper-light);
    box-shadow: 0 1px 3px rgb(0 0 0 / 45%);
    opacity: 0.55;
    rotate: var(--tilt);
    transition: opacity 160ms, translate 200ms ease-out, scale 200ms ease-out;

    &:hover,
    &:focus-visible {
      opacity: 0.9;
    }

    &.current {
      opacity: 1;
      rotate: 0deg;
      scale: 1.1;
      translate: 0 -0.2rem;
    }

    img {
      display: block;
      width: 100%;
      aspect-ratio: 4 / 3;
      object-fit: cover;
      background: var(--paper-deep);
    }
  }

  // On a wider screen it's a column down the left edge, and the print on show leans out toward the stack
  @media (min-width: 48rem) {
    .strip {
      position: fixed;
      top: 1rem;
      bottom: 1rem;
      left: 0.75rem;
      flex-direction: column;
      width: 6.5rem;
      max-width: none;
      padding: 1.5rem 0.9rem;
      overflow: hidden auto;
      mask-image: linear-gradient(transparent, #000 1.5rem, #000 calc(100% - 1.5rem), transparent);
    }

    .mini {
      width: 100%;

      &.current {
        translate: 0.35rem 0;
      }
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .print {
      transition: none;
    }
  }
</style>
