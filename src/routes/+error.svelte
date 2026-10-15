<script lang="ts">
  import { resolve } from '$app/paths'
  import { page } from '$app/state'
  import Postcard from '#lib/components/Postcard.svelte'
  import Stamp from '#lib/components/Stamp.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  const { t } = useI18n()
</script>

<svelte:head>
  <title>{page.status}</title>
</svelte:head>

<main class="page solo">
  <Postcard tilt={false} class="solo-card">
    <p class="status">{page.status}</p>
    <h1>{page.error?.message}</h1>
    <p><a href={resolve('/')}>{t('error.home')}</a></p>
    {#snippet address()}
      <Stamp tilt={-8}>{t('error.returnToSender')}</Stamp>
    {/snippet}
  </Postcard>
</main>

<style lang="scss">
  .status {
    margin: 0;
    color: var(--sepia);
    font-family: var(--font-type);
    font-size: clamp(3rem, 2rem + 5vw, 5rem);
    line-height: 1;
  }

  h1 {
    margin: 0.5rem 0 1rem;
  }
</style>
