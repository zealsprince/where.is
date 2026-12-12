<script lang="ts">
  import { formatBytes } from '#lib/bytes.ts'
  import Meter from '#lib/components/Meter.svelte'
  import Tally from '#lib/components/Tally.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  interface Props {
    used: number
    /** Null when the space has no ceiling */
    limit: number | null
    /** The figure set large, for the page that's about this */
    large?: boolean
    /** The caption under the figure, to stand beside other counts on a card */
    stacked?: boolean
  }

  const { used, limit, large = false, stacked = false }: Props = $props()
  const i18n = useI18n()
  const { t } = i18n
</script>

<!-- How much room a space's photos take: the size, what it's out of, and the ruled meter under them -->
<div class="room" class:large>
  <!-- The camera says it to the eye -->
  <span class="visually-hidden">{t('admin.space.photos')}</span>
  <Tally {stacked} glyph="camera" figure={formatBytes(used, i18n.locale)} caption={limit === null
    ? t('admin.room.unlimited')
    : t('admin.room.of', {
        limit: formatBytes(limit, i18n.locale),
      })} />
  {#if limit}
    <Meter value={used / limit} />
  {/if}
</div>

<style lang="scss">
  .room {
    display: grid;
    gap: 0.35rem;
  }

  .room.large :global(.figure) {
    font-size: 1.9rem;
  }

  .room.large :global(.caption) {
    font-size: 1rem;
  }
</style>
