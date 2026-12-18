<script lang="ts">
  import Choice from '#lib/components/form/Choice.svelte'
  import { PHOTO_METADATA } from '#lib/exif.ts'
  import { useI18n } from '#lib/i18n/context.ts'

  interface Props {
    /** Keeps it all when nothing was picked yet */
    value?: string | null
  }

  const { value }: Props = $props()
  const { t } = useI18n()

  const options = $derived(PHOTO_METADATA.map(metadata => ({
    value: metadata,
    label: t(`form.metadataChoice.${metadata}`),
  })))
</script>

<!-- How much of what the camera wrote comes along with a batch of photos -->
<Choice name="metadata" legend={t('form.metadata')} {options} value={value || 'keep'} />
<p class="hint">{t('form.metadataHint')}</p>
