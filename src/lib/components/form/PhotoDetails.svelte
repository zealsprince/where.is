<script lang="ts">
  import type { PhotoExif } from '#lib/exif.ts'
  import Choice from '#lib/components/form/Choice.svelte'
  import More from '#lib/components/form/More.svelte'
  import Where from '#lib/components/form/Where.svelte'
  import { takenInput } from '#lib/exif.ts'
  import { useI18n } from '#lib/i18n/context.ts'

  interface Props {
    photo: { exif?: PhotoExif | null, takenAt?: string | null }
    /** What was typed when a save came back, shown in place of what's stored */
    typed?: Partial<Record<'lat' | 'lng' | 'takenAt' | 'clear', string>> | null
  }

  const { photo, typed = null }: Props = $props()
  const { t } = useI18n()

  const lat = $derived(typed
    ? typed.lat
    : photo.exif?.lat)
  const lng = $derived(typed
    ? typed.lng
    : photo.exif?.lng)
  const takenAt = $derived(typed
    ? typed.takenAt ?? ''
    : takenInput(photo.takenAt))

  const options = $derived((['', 'place', 'camera'] as const).map(value => ({
    value,
    label: t(`form.clearChoice.${value || 'none'}`),
  })))
</script>

<!-- Where and when a photo was taken, by hand. The save only writes these when this was in the form, so a form
     without it leaves them alone -->
<More label={t('form.details')} open={Boolean(typed)}>
  <Where values={[lat, lng]} />
  <p class="hint">{t('form.detailsHint')}</p>
  <label>
    {t('form.takenAt')}
    <input type="datetime-local" name="takenAt" step="1" value={takenAt} />
  </label>
  <Choice name="clear" legend={t('form.clear')} {options} value={typed?.clear ?? ''} />
</More>
