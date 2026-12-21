<script lang="ts">
  import type { Drop } from '#lib/drag.ts'
  import { sortable } from '#lib/drag.ts'
  import { useI18n } from '#lib/i18n/context.ts'
  import { photoUrl } from '#lib/photos.ts'
  import ToolGlyph from './ToolGlyph.svelte'

  interface Shot {
    id: number
    caption: string | null
    entryId: number | null
  }

  interface Props {
    photos: readonly Shot[]
    // The entry being edited. Left out for a new one, which starts with nothing ticked
    entryId?: number
    // What was ticked when a save failed, in its order, which wins over what the entry holds
    chosen?: readonly number[]
  }

  const { photos, entryId, chosen }: Props = $props()
  const { t } = useI18n()
  const uid = $props.id()
  const group = `picker-${uid}`

  // The ticked photos in the order they go on the entry, the first its cover. Taken once from the page as it was when
  // the form opened, then it's mine to change. The form closes on save and opens fresh
  const opening = () => chosen
    ? chosen.filter(id => photos.some(photo => photo.id === id))
    : photos.filter(photo => entryId !== undefined && photo.entryId === entryId).map(photo => photo.id)
  let picked = $state<number[]>(opening())

  const byId = $derived(new Map(photos.map(photo => [photo.id, photo])))
  const rest = $derived(photos.filter(photo => !picked.includes(photo.id)))

  function toggle(id: number) {
    picked = picked.includes(id)
      ? picked.filter(each => each !== id)
      : [...picked, id]
  }

  function move(index: number, to: number) {
    const next = [...picked]
    const [id] = next.splice(index, 1)
    next.splice(to, 0, id)
    picked = next
  }

  // Set down among the ticked ones, it's ticked at that spot. Right after the last of them it goes on the end, and
  // anywhere among the unticked it comes off
  function dropped({ id, before }: Drop) {
    const firstLoose = rest.find(photo => photo.id !== id)?.id ?? null
    const others = picked.filter(each => each !== id)

    if (before !== null && others.includes(before))
      others.splice(others.indexOf(before), 0, id)
    else if (before === firstLoose)
      others.push(id)
    picked = others
  }
</script>

<!-- Ticked photos lead, in the order they'll show. A photo already with another entry is dimmed, ticking it moves it
     over. A form sends its checkboxes in page order, so the ticked ones going first is the order. Without scripts the
     boxes still tick and untick, and only the reordering needs them -->
<fieldset class="picker">
  <legend>{t('trip.entryPhotos')}</legend>
  <input type="hidden" name="photos" value="on" />
  <div class="shots" {@attach sortable({ group, key: 'picker', ondrop: dropped })}>
    {#each picked as id, index (id)}
      {@const photo = byId.get(id)}
      {#if photo}
        <div class="shot picked" data-drag={id}>
          <label>
            <input type="checkbox" name="photoIds" value={id} checked onchange={() => toggle(id)} aria-label={t('trip.untick')} />
            <img src={photoUrl(id, 'thumb')} alt={photo.caption ?? ''} loading="lazy" />
          </label>
          {#if index === 0}
            <span class="cover">{t('trip.cover')}</span>
          {/if}
          <div class="nudge">
            {#if index > 0}
              <button type="button" class="glyph-button" title={t('trip.makeCover')} aria-label={t('trip.makeCover')} onclick={() => move(index, 0)}>
                <ToolGlyph tool="cover" />
              </button>
              <button type="button" class="glyph-button" title={t('trip.earlier')} aria-label={t('trip.earlier')} onclick={() => move(index, index - 1)}>
                <ToolGlyph tool="left" />
              </button>
            {/if}
            {#if index < picked.length - 1}
              <button type="button" class="glyph-button" title={t('trip.later')} aria-label={t('trip.later')} onclick={() => move(index, index + 1)}>
                <ToolGlyph tool="right" />
              </button>
            {/if}
          </div>
        </div>
      {/if}
    {/each}

    {#each rest as photo (photo.id)}
      <div class="shot" class:taken={photo.entryId !== null && photo.entryId !== entryId} data-drag={photo.id}>
        <label>
          <input type="checkbox" name="photoIds" value={photo.id} onchange={() => toggle(photo.id)} aria-label={t('trip.tick')} />
          <img src={photoUrl(photo.id, 'thumb')} alt={photo.caption ?? ''} loading="lazy" />
        </label>
      </div>
    {/each}
  </div>
</fieldset>

<style lang="scss">
  @use 'styles/type';

  .picker {
    margin: 0;
    padding: 0.5rem;
    border: 1px dashed var(--line);

    legend {
      @include type.label;
      color: var(--ink-soft);
    }
  }

  .shots {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(5.75rem, 1fr));
    gap: 0.4rem;
  }

  .shot {
    position: relative;

    label {
      display: block;
    }

    // Above the photo even when it's faded, since the fade stacks the photo over its box
    input {
      position: absolute;
      z-index: 1;
      top: 0.2rem;
      left: 0.2rem;
    }

    img {
      display: block;
      width: 100%;
      aspect-ratio: 1;
      object-fit: cover;
      border-radius: 2px;
    }
  }

  .picked img {
    outline: 2px solid var(--stamp);
  }

  .taken img {
    opacity: 0.45;
  }

  .cover {
    position: absolute;
    top: 0.2rem;
    right: 0.2rem;
    padding: 0 0.3rem;
    border-radius: 2px;
    background: var(--ink);
    color: var(--paper);
    @include type.chip;
  }

  // Under the photo, so they never cover it. Three of them fit the narrowest tile
  .nudge {
    display: flex;
    justify-content: center;
    gap: 0.2rem;
    margin-top: 0.25rem;
  }
</style>
