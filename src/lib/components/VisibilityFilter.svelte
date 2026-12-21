<script lang="ts">
  import { useI18n } from '#lib/i18n/context.ts'
  import { PHOTO_VISIBILITIES } from '#lib/visibility.ts'

  interface Props {
    // The photos it counts, each with who sees it. Null is whoever can see the trip
    photos: readonly { visibility?: string | null }[]
    // Null shows them all, '' only the ones open to whoever sees the trip
    value: string | null
  }

  let { photos, value = $bindable() }: Props = $props()
  const { t } = useI18n()

  const count = (choice: string) => photos.filter(photo => (photo.visibility ?? '') === choice).length
  const choices = $derived(['', ...PHOTO_VISIBILITIES].map(choice => ({
    choice,
    count: count(choice),
  })))

  // A choice that no photo has is gone, and the filter with it once only one kind is left
  const shown = $derived(choices.filter(({ count }) => count > 0))
  const labelOf = (choice: string) => t(`admin.trips.photoVisibility.${(choice || 'all') as 'all' | typeof PHOTO_VISIBILITIES[number]}`)

  // A filter whose kind has run out goes back to all of them
  $effect(() => {
    if (value !== null && !count(value))
      value = null
  })
</script>

{#if shown.length > 1}
  <div class="filter" role="group" aria-label={t('photoFilter.label')}>
    <button type="button" class="chip" aria-pressed={value === null} onclick={() => value = null}>
      {t('photoFilter.any')} <span class="count">{photos.length}</span>
    </button>
    {#each shown as { choice, count } (choice)}
      <button type="button" class="chip" aria-pressed={value === choice} onclick={() => value = value === choice
        ? null
        : choice}>
        {labelOf(choice)} <span class="count">{count}</span>
      </button>
    {/each}
  </div>
{/if}

<style lang="scss">
  @use 'styles/type';

  .filter {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin: 0 0 1rem;
  }

  .chip {
    display: inline-flex;
    gap: 0.35rem;
    align-items: baseline;
    padding: 0.2rem 0.6rem;
    border: 1px dashed var(--line);
    border-radius: 999px;
    background: transparent;
    color: var(--ink-soft);

    @include type.chip;

    &[aria-pressed='true'] {
      border-style: solid;
      border-color: var(--ink);
      background: var(--ink);
      color: var(--paper);
    }
  }

  .count {
    opacity: 0.7;
  }
</style>
