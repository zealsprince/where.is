<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import Postcard from '#lib/components/Postcard.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  const { form }: PageProps = $props()
  const { t } = useI18n()
</script>

<svelte:head>
  <title>{t('unsubscribe.title')}</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<main class="page solo">
  <Postcard tilt={false} airmail class="solo-card">
    {#if form?.done}
      <h1>{t('unsubscribe.done')}</h1>
      <p><a href={resolve('/me')}>{t('unsubscribe.again')}</a></p>
    {:else}
      <h1>{t('unsubscribe.heading')}</h1>
      <p>{t('unsubscribe.body')}</p>
      <form method="POST">
        <button type="submit">{t('unsubscribe.confirm')}</button>
      </form>
    {/if}
  </Postcard>
</main>
