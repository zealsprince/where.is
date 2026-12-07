<script lang="ts">
  import type { VISIBILITIES } from '#lib/visibility.ts'
  import Stamp from '#lib/components/Stamp.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  interface Props {
    visibility: (typeof VISIBILITIES)[number]
  }

  const { visibility }: Props = $props()
  const { t } = useI18n()
</script>

<!-- Who sees it, in ink when it's out for everyone and in the red stamp when it's held back -->
<Stamp size="small" tone={visibility === 'public'
  ? 'ink'
  : 'stamp'} tilt={-2}>{t(`admin.trips.visibility.${visibility}`)}</Stamp>
