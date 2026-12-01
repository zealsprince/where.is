<script lang="ts">
  import type { PageProps } from './$types'
  import Postcard from '#lib/components/Postcard.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  const { data, form }: PageProps = $props()
  const { t } = useI18n()
</script>

<svelte:head>
  <title>{t('invite.title')}</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<main class="page solo">
  <Postcard tilt={false} class="solo-card">
    <h1>{t('invite.title')}</h1>

    {#if form?.sent}
      <p>{t('invite.sent')}</p>
    {:else if data.addressed}
      <p>{t('invite.yours')}</p>
      <form class="form" method="POST">
        <button type="submit">{t('invite.enter')}</button>
      </form>
    {:else}
      <p>{t('invite.intro')}</p>
      <form class="form" method="POST">
        <label>
          {t('login.email')}
          <input type="email" name="email" required autocomplete="email" value={form?.email ?? ''} />
        </label>
        {#if form?.error}
          <p role="alert">{form.error}</p>
        {/if}
        <button type="submit">{t('login.submit')}</button>
      </form>
    {/if}
  </Postcard>
</main>
