<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import { formatBytes } from '#lib/bytes.ts'
  import Meter from '#lib/components/Meter.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { VISIBILITIES } from '#lib/visibility.ts'

  const { data, form }: PageProps = $props()
  const i18n = useI18n()
  const { t } = i18n

  const home = $derived(resolve('/[[space=space]]', { space: data.address ?? undefined }))

  // What the form sent back when it failed, else what's stored
  const shownTo = $derived(form?.scope === 'shownTo' && form.error
    ? { homes: form.homes ?? data.shownTo.homes, someday: form.someday ?? data.shownTo.someday }
    : data.shownTo)
</script>

{#snippet shownToSelect(name: 'homes' | 'someday', value: string)}
  <label>
    {t(`admin.space.${name}`)}
    <select {name}>
      {#each VISIBILITIES as visibility (visibility)}
        <option value={visibility} selected={visibility === value}>{t(`admin.space.choices.${visibility}`)}</option>
      {/each}
    </select>
  </label>
  <p class="muted">{t(`admin.space.${name}Hint`)}</p>
{/snippet}

<svelte:head>
  <title>{t('admin.space.title')}</title>
</svelte:head>

<main class="page">
  <h1>{t('admin.space.title')}</h1>

  <section>
    <h2>{t('admin.space.address')}</h2>
    <p><a href={home}>{data.address
      ? `/${data.address}`
      : t('admin.space.atRoot')}</a></p>
    {#if data.site}
      <p class="muted">{t('admin.space.siteAddress')} <a href={resolve('/admin/site/settings')}>{t('admin.site.settings.title')}</a></p>
    {/if}
  </section>

  <section>
    <h2>{t('admin.space.shownTo')}</h2>
    <form method="POST" action="?/shownTo" class="form">
      {@render shownToSelect('homes', shownTo.homes)}
      {@render shownToSelect('someday', shownTo.someday)}
      {#if form?.scope === 'shownTo' && form.error}
        <p role="alert">{form.error}</p>
      {:else if form?.scope === 'shownTo' && 'saved' in form}
        <p role="status">{t('space.saved')}</p>
      {/if}
      <button type="submit">{t('admin.trips.save')}</button>
    </form>
  </section>

  <section>
    <h2>{t('admin.space.photos')}</h2>
    <p class="figure">{data.room.limit === null
      ? t('admin.space.usedUnlimited', {
          used: formatBytes(data.room.used, i18n.locale),
        })
      : t('admin.storage.used', {
          used: formatBytes(data.room.used, i18n.locale),
          limit: formatBytes(data.room.limit, i18n.locale),
        })}</p>
    {#if data.room.limit}
      <Meter value={data.room.used / data.room.limit} />
    {/if}
  </section>

  {#if data.traveller && data.handle}
    <section>
      <h2>{t('space.manage')}</h2>
      <form method="POST" action="?/rename" class="form">
        <label>
          {t('space.handle')}
          <input name="handle" required minlength="2" maxlength="30" pattern="[a-z0-9\-]+" autocomplete="off" value={form?.scope === 'space' && 'handle' in form
            ? form.handle
            : data.handle} />
        </label>
        <p class="muted">{t('space.handleHint')}</p>
        {#if form?.scope === 'space' && form.error}
          <p role="alert">{form.error}</p>
        {:else if form?.scope === 'space' && 'saved' in form}
          <p role="status">{t('space.saved')}</p>
        {/if}
        <button type="submit">{t('space.rename')}</button>
      </form>
    </section>

    <!-- Can't be undone, so it stays folded away and wants the handle typed back -->
    <details class="delete" open={form?.scope === 'delete'}>
      <summary>{t('space.delete')}</summary>
      <form method="POST" action="?/delete" class="form">
        <p class="muted">{t('space.deleteIntro')}</p>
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
  section {
    margin-bottom: 2rem;
  }

  .figure {
    font-family: var(--font-type);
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
