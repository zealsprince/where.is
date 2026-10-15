<script lang="ts">
  import { resolve } from '$app/paths'
  import Postcard from '#lib/components/Postcard.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  const { t } = useI18n()
</script>

<svelte:head>
  <title>{t('verify.title')}</title>
</svelte:head>

<main class="page solo">
  <Postcard tilt={false} class="solo-card">
    <h1>{t('verify.heading')}</h1>
    <p>{t('verify.body')} <a href={resolve('/login')}>{t('verify.retry')}</a>.</p>
  </Postcard>
</main>
