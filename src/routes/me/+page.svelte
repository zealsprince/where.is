<script lang="ts">
  import type { PageProps } from './$types'
  import ReaderPassport from '#lib/components/ReaderPassport.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  const { data }: PageProps = $props()
  const { t } = useI18n()
</script>

<svelte:head>
  <title>{t('passport.title')}</title>
</svelte:head>

<main class="page wide">
  <ReaderPassport {data} level={1} />
</main>
