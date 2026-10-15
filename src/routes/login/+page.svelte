<script lang="ts">
  import type { PageProps } from './$types'
  import Postcard from '#lib/components/Postcard.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  const { form }: PageProps = $props()
  const { t } = useI18n()
</script>

<svelte:head>
  <title>{t('login.title')}</title>
</svelte:head>

<main class="page solo">
  <Postcard tilt={false} class="solo-card">
    <h1>{t('login.title')}</h1>

    {#if form?.sent}
      <p>{t('login.sent')}</p>
    {:else}
      <p>{t('login.intro')}</p>
      <form class="form" method="POST">
        <label>
          {t('login.email')}
          <input type="email" name="email" required autocomplete="email" value={form?.email ?? ''} />
        </label>
        <label>
          {t('login.message')}
          <textarea name="message" rows="3">{form?.message ?? ''}</textarea>
        </label>
        {#if form?.error}
          <p role="alert">{form.error}</p>
        {/if}
        <button type="submit">{t('login.submit')}</button>
      </form>
    {/if}
  </Postcard>
</main>
