<script lang="ts">
  import type { PageProps } from './$types'
  import { useI18n } from '#lib/i18n/context.ts'

  const { form }: PageProps = $props()
  const { t } = useI18n()
</script>

<svelte:head>
  <title>{t('invite.title')}</title>
</svelte:head>

<main style="max-width: 40rem; margin: 0 auto; padding: 1rem;">
  <h1>{t('invite.title')}</h1>

  {#if form?.sent}
    <p>{t('invite.sent')}</p>
  {:else}
    <p>{t('invite.intro')}</p>
    <form method="POST" style="display: grid; gap: 0.75rem;">
      <label style="display: grid; gap: 0.25rem;">
        {t('login.email')}
        <input type="email" name="email" required autocomplete="email" value={form?.email ?? ''} />
      </label>
      {#if form?.error}
        <p role="alert">{form.error}</p>
      {/if}
      <button type="submit">{t('login.submit')}</button>
    </form>
  {/if}
</main>
