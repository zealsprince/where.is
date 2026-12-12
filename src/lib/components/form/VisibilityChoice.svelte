<script lang="ts">
  import Choice from '#lib/components/form/Choice.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { VISIBILITIES } from '#lib/visibility.ts'

  interface Props {
    value: string | null | undefined
    name?: string
    legend?: string
  }

  const { value, name = 'visibility', legend }: Props = $props()
  const { t } = useI18n()

  const options = $derived(VISIBILITIES.map(visibility => ({
    value: visibility,
    label: t(`admin.trips.visibility.${visibility}`),
  })))
</script>

<Choice {name} legend={legend ?? t('admin.trips.fields.visibility')} {options} {value} />
