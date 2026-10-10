<script lang="ts">
  import { resolve } from '$app/paths'
  import { useI18n } from '#lib/i18n/context.ts'

  const { t } = useI18n()
</script>

<svelte:head>
  <title>{t('verify.title')}</title>
</svelte:head>

<main style="max-width: 40rem; margin: 0 auto; padding: 1rem;">
  <h1>{t('verify.heading')}</h1>
  <p>{t('verify.body')} <a href={resolve('/login')}>{t('verify.retry')}</a>.</p>
</main>
