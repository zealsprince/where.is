<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import { useI18n } from '#lib/i18n/context.ts'
  import { spaceParam } from '#lib/spaces.ts'

  const { data, form }: PageProps = $props()
  const { t } = useI18n()

  const action = $derived(data.traveller
    ? 'rename'
    : data.open
      ? 'open'
      : 'ask')
</script>

<svelte:head>
  <title>{t('space.title')}</title>
</svelte:head>

<main class="page">
  <h1>{t('space.title')}</h1>

  {#if data.traveller && data.handle}
    <p>{t('space.yours')} <a href={resolve('/[[space=space]]', {
      space: spaceParam(data.handle),
    })}>/{spaceParam(data.handle)}</a></p>
  {:else if data.waiting && data.handle}
    <p>{t('space.waiting', {
      handle: spaceParam(data.handle),
    })}</p>
    <form method="POST" action="?/withdraw">
      <button type="submit">{t('space.withdraw')}</button>
    </form>
  {:else}
    <p>{data.open
      ? t('space.openIntro')
      : t('space.askIntro')}</p>
  {/if}

  {#if !data.waiting}
    <form method="POST" action="?/{action}" class="form">
      <label>
        {t('space.handle')}
        <input name="handle" required minlength="2" maxlength="30" pattern="[a-z0-9\-]+" autocomplete="off" value={form?.handle ?? data.handle ?? ''} />
      </label>
      <p class="hint">{t('space.handleHint')}</p>
      {#if form?.error}
        <p role="alert">{form.error}</p>
      {:else if form?.saved}
        <p role="status">{t('space.saved')}</p>
      {/if}
      <button type="submit">{t(`space.${action}`)}</button>
    </form>
  {/if}
</main>

<style lang="scss">
  .hint {
    margin: 0;
    color: var(--ink-soft);
  }
</style>
