<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import Postcard from '#lib/components/Postcard.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  const { data }: PageProps = $props()
  const { t } = useI18n()
</script>

<svelte:head>
  <title>{data.ready
    ? t('verify.readyTitle')
    : t('verify.title')}</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<main class="page solo">
  <Postcard tilt={false} airmail={data.ready} class="solo-card">
    {#if data.ready}
      <h1>{t('verify.ready')}</h1>
      <p>{t('verify.readyBody')}</p>
      <form method="POST">
        <button type="submit">{t('verify.confirm')}</button>
      </form>
    {:else}
      <h1>{t('verify.heading')}</h1>
      <p>{t('verify.body')} <a href={resolve('/login')}>{t('verify.retry')}</a>.</p>
    {/if}
  </Postcard>
</main>
