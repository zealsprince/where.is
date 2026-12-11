<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import { formatBytes } from '#lib/bytes.ts'
  import { useI18n } from '#lib/i18n/context.ts'
  import { spaceParam } from '#lib/spaces.ts'

  const { data, form }: PageProps = $props()
  const i18n = useI18n()
  const { t } = i18n
</script>

<svelte:head>
  <title>{t('admin.site.settings.title')}</title>
</svelte:head>

<main class="page">
  <h1>{t('admin.site.settings.title')}</h1>

  <section>
    <h2>{t('admin.site.settings.address')}</h2>
    <p>{data.handle
      ? t('admin.site.settings.moved', {
          handle: spaceParam(data.handle),
        })
      : t('admin.site.settings.atRoot')}</p>
    <form method="POST" action="?/handle" class="form">
      <label>
        {t('space.handle')}
        <input name="handle" minlength="2" maxlength="30" pattern="[a-z0-9\-]+" autocomplete="off" value={form?.scope === 'handle'
          ? form.handle
          : data.handle ?? ''} />
      </label>
      <p class="muted">{t('space.handleHint')} {t('admin.site.settings.handleHint')}</p>
      {#if form?.scope === 'handle' && 'error' in form}
        <p role="alert">{form.error}</p>
      {:else if form?.scope === 'handle' && 'saved' in form}
        <p role="status">{t('space.saved')}</p>
      {/if}
      <button type="submit">{t('admin.site.settings.save')}</button>
    </form>
    {#if data.handle}
      <p><a href={resolve('/[[space=space]]', {})}>{t('admin.site.settings.seeLanding')}</a></p>
    {/if}
  </section>

  <section>
    <h2>{t('admin.site.settings.signUps')}</h2>
    <form method="POST" action="?/signUps" class="form">
      <label>
        {t('admin.site.settings.whoSignsUp')}
        <select name="signUps">
          <option value="closed" selected={!data.signUps}>{t('admin.site.settings.signUpsClosed')}</option>
          <option value="open" selected={data.signUps}>{t('admin.site.settings.signUpsOpen')}</option>
        </select>
      </label>
      <p class="muted">{t('admin.site.settings.signUpsHint')}</p>
      {#if form?.scope === 'signUps' && 'error' in form}
        <p role="alert">{form.error}</p>
      {:else if form?.scope === 'signUps' && 'saved' in form}
        <p role="status">{t('space.saved')}</p>
      {/if}
      <button type="submit">{t('admin.site.settings.save')}</button>
    </form>
  </section>

  <section>
    <h2>{t('admin.site.settings.inForce')}</h2>
    <dl class="ledger-lines">
      <dt>{t('admin.site.settings.spaces')}</dt>
      <dd>{t(`admin.travellers.modes.${data.mode}`)}</dd>
      <dt>{t('admin.site.settings.room')}</dt>
      <dd>{formatBytes(data.storageLimit, i18n.locale)}</dd>
    </dl>
    <p class="muted">{t('admin.site.settings.fromEnv')}</p>
  </section>
</main>

<style lang="scss">
  section {
    margin-bottom: 2.5rem;
  }

  // Two columns ruled like a ledger: what it is, and what it's set to
  .ledger-lines {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 0;
    margin: 0 0 0.75rem;

    dt,
    dd {
      margin: 0;
      padding: 0.45rem 0;
      border-bottom: 1px dashed var(--line);
    }

    dt {
      padding-right: 1.5rem;
      color: var(--sepia);
      font-family: var(--font-type);
    }
  }
</style>
