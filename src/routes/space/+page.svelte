<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import HandleTag from '#lib/components/HandleTag.svelte'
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
    <p class="yours">{t('space.yours')} <HandleTag handle="/{spaceParam(data.handle)}" href={resolve('/[[space=space]]', {
      space: spaceParam(data.handle),
    })} /></p>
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
      {#if form?.error && form.scope !== 'delete'}
        <p role="alert">{form.error}</p>
      {:else if form?.saved}
        <p role="status">{t('space.saved')}</p>
      {/if}
      <button type="submit">{t(`space.${action}`)}</button>
    </form>
  {/if}

  {#if data.traveller && data.handle}
    <!-- Can't be undone, so it stays folded away and wants the handle typed back -->
    <details class="delete" open={form?.scope === 'delete'}>
      <summary>{t('space.delete')}</summary>
      <form method="POST" action="?/delete" class="form">
        <p class="hint">{t('space.deleteIntro')}</p>
        <label>
          {t('space.typeHandle', { handle: data.handle })}
          <input name="handle" required autocomplete="off" pattern={data.handle} />
        </label>
        {#if form?.scope === 'delete' && form.error}
          <p role="alert">{form.error}</p>
        {/if}
        <button type="submit" class="danger">{t('space.deleteSubmit')}</button>
      </form>
    </details>
  {/if}
</main>

<style lang="scss">
  .yours {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 0.75rem;
    align-items: center;
  }

  .hint {
    margin: 0;
    color: var(--ink-soft);
  }

  .delete {
    margin-top: 2.5rem;
    padding-top: 1rem;
    border-top: 1px dashed var(--line);

    form {
      margin-top: 0.75rem;
    }
  }
</style>
