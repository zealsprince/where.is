<script lang="ts">
  import { cubicIn, cubicOut } from 'svelte/easing'
  import { useI18n } from '#lib/i18n/context.ts'
  import { photoUrl, stackPrint } from '#lib/photos.ts'

  interface Shot {
    id: number
    caption: string | null
    stopName: string | null
    takenAt: string | null
    width: number
    height: number
  }

  interface Props {
    photos: Shot[]
    /** The photo on show, null while the viewer is shut */
    index: number | null
  }

  let { photos, index = $bindable() }: Props = $props()
  const { t, formatDate } = useI18n()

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
        photo.takenAt && formatDate(photo.takenAt.slice(0, 10)),
      ].filter(Boolean).join(', ')
    : '')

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
    if (index !== null)
      index = (index + by + photos.length) % photos.length
  }

  function onkeydown(event: KeyboardEvent) {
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

  function grab(event: PointerEvent) {
    if (event.button !== 0)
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
    grip = null
    drag = null

    if (y > CLOSE && !sideways) {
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
          css: (_t: number, u: number) => `transform: translate(${-u * 110}vw, ${u * 4}rem) rotate(${-u * 28}deg)`,
        }
      : {
          duration: 220,
          css: (t: number) => `opacity: ${t}`,
        }
  }
</script>

<dialog bind:this={dialog} aria-label={t('trip.photos')} onclose={() => index = null} {onkeydown} {onclick}>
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
        </figure>
      {/each}
    </div>

    {#if photos.length > 1}
      <nav>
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
      </nav>
    {/if}
  {/if}
</dialog>

<style lang="scss">
  dialog {
    width: 100vw;
    max-width: none;
    height: 100dvh;
    max-height: none;
    margin: 0;
    padding: 1.5rem 1rem 1rem;
    border: 0;
    background: transparent;
    overflow: hidden;

    &[open] {
      display: grid;
      grid-template-rows: minmax(0, 1fr) auto;
      gap: 1rem;
      justify-items: center;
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
    transition: translate 280ms cubic-bezier(0.2, 0.8, 0.3, 1), rotate 280ms cubic-bezier(0.2, 0.8, 0.3, 1), filter 280ms ease-out;
    user-select: none;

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
    width: min(var(--width), calc((100dvh - 12rem) * var(--ratio)), calc(100vw - 3.25rem));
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
    font-family: var(--font-type);
    font-size: 0.9rem;
    line-height: 1.35;
  }

  .details {
    color: var(--sepia);
    font-size: 0.8rem;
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
    font-family: var(--font-type);
    font-size: 0.9rem;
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

  .close {
    position: fixed;
    top: 1rem;
    right: 1rem;
    z-index: 10;
  }

  @media (prefers-reduced-motion: reduce) {
    .print {
      transition: none;
    }
  }
</style>
