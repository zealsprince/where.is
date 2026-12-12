<script lang="ts">
  import Choice from '#lib/components/form/Choice.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { MODES } from '#lib/look.ts'

  interface Props {
    value: string | null | undefined
    name?: string
    legend?: string
  }

  const { value, name = 'mode', legend }: Props = $props()
  const { t } = useI18n()

  // Not set comes first and posts empty, the way the select's first option did
  const options = $derived([
    {
      value: '',
      label: t('admin.trips.modeNone'),
    },
    ...MODES.map(mode => ({
      value: mode,
      label: t(`look.modes.${mode}`),
      mode,
    })),
  ])
</script>

<Choice {name} legend={legend ?? t('admin.trips.fields.mode')} {options} {value} />
