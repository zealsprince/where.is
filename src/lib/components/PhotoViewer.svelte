<script lang="ts">
  import { useI18n } from '#lib/i18n/context.ts'
  import { photoUrl } from '#lib/photos.ts'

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

  let dialog: HTMLDialogElement | undefined = $state()

  const photo = $derived(index === null
    ? null
    : photos[index] ?? null)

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
</script>

<dialog bind:this={dialog} aria-label={t('trip.photos')} onclose={() => index = null} {onkeydown} {onclick}>
  {#if photo && index !== null}
    <figure>
      <img src={photoUrl(photo.id, 'large')} alt={photo.caption ?? ''} width={photo.width} height={photo.height} />
      {#if photo.caption || details}
        <figcaption>
          {#if photo.caption}
            <span>{photo.caption}</span>
          {/if}
          {#if details}
            <span class="details">{details}</span>
          {/if}
        </figcaption>
      {/if}
    </figure>
    <nav>
      {#if photos.length > 1}
        <button type="button" onclick={() => step(-1)}>{t('viewer.previous')}</button>
        <span class="count">{t('viewer.count', { n: index + 1, total: photos.length })}</span>
        <button type="button" onclick={() => step(1)}>{t('viewer.next')}</button>
      {/if}
      <button type="button" class="close" onclick={() => index = null}>{t('viewer.close')}</button>
    </nav>
  {/if}
</dialog>

<style lang="scss">
  dialog {
    width: 100vw;
    max-width: none;
    height: 100dvh;
    max-height: none;
    margin: 0;
    padding: 1rem;
    border: 0;
    background: transparent;

    &[open] {
      display: grid;
      grid-template-rows: minmax(0, 1fr) auto;
      gap: 0.75rem;
      justify-items: center;
    }

    &::backdrop {
      background: rgb(31 58 95 / 88%);
    }
  }

  // The same print as the thumbnails, just held up closer. It wraps the photo, so a portrait shot doesn't sit in a landscape frame
  figure {
    align-self: center;
    width: fit-content;
    max-width: 100%;
    margin: 0;
    padding: 0.6rem 0.6rem 0;
    border: 1px solid var(--line);
    background: var(--paper-light);
    box-shadow: var(--shadow);

    &:not(:has(figcaption)) {
      padding-bottom: 0.6rem;
    }
  }

  // The height leaves room for the frame, the caption and the buttons under it
  img {
    display: block;
    width: auto;
    max-width: 100%;
    height: auto;
    max-height: calc(100dvh - 11rem);
  }

  // Zero wide with a full minimum, so a long caption wraps under the photo and never stretches the frame
  figcaption {
    display: grid;
    gap: 0.1rem;
    width: 0;
    min-width: 100%;
    padding: 0.5rem 0.1rem 0.6rem;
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
    flex-wrap: wrap;
    gap: 0.5rem 0.75rem;
    align-items: center;
    justify-content: center;
    color: var(--paper);
    font-family: var(--font-type);
    font-size: 0.9rem;
  }

  button {
    background: var(--paper-light);
    color: var(--ink);
  }

  .close {
    margin-left: 0.75rem;
  }
</style>
