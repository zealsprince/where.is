<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import { formatBytes } from '#lib/bytes.ts'
  import Choice from '#lib/components/form/Choice.svelte'
  import Pigeonholes from '#lib/components/Pigeonholes.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { spaceParam } from '#lib/spaces.ts'

  const { data, form }: PageProps = $props()
  const i18n = useI18n()
  const { t } = i18n

  // What the site runs with, as plates that say what's set and link nowhere
  const inForce = $derived([
    {
      label: t('admin.site.settings.spaces'),
      figure: t(`admin.site.settings.modeNames.${data.mode}`),
      line: t(`admin.travellers.modes.${data.mode}`),
    },
    {
      label: t('admin.site.settings.room'),
      figure: formatBytes(data.storageLimit, i18n.locale),
      line: t('admin.site.settings.roomLine'),
    },
  ])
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
      <div class="field">
        <label for="site-handle">{t('space.handle')}</label>
        <div class="joined">
          <input id="site-handle" name="handle" minlength="2" maxlength="30" pattern="[a-z0-9\-]+" autocomplete="off" value={form?.scope === 'handle'
            ? form.handle
            : data.handle ?? ''} />
          <button type="submit">{t('admin.site.settings.save')}</button>
        </div>
      </div>
      <p class="hint">{t('space.handleHint')} {t('admin.site.settings.handleHint')}</p>
      {#if form?.scope === 'handle' && 'error' in form}
        <p role="alert">{form.error}</p>
      {:else if form?.scope === 'handle' && 'saved' in form}
        <p role="status">{t('space.saved')}</p>
      {/if}
    </form>
    {#if data.handle}
      <p><a href={resolve('/[[space=space]]', {})}>{t('admin.site.settings.seeLanding')}</a></p>
    {/if}
  </section>

  <section>
    <h2>{t('admin.site.settings.signUps')}</h2>
    <form method="POST" action="?/signUps" class="form">
      <div class="form-foot">
        <Choice name="signUps" legend={t('admin.site.settings.whoSignsUp')} options={[
          {
            value: 'closed',
            label: t('admin.site.settings.signUpsClosed'),
          },
          {
            value: 'open',
            label: t('admin.site.settings.signUpsOpen'),
          },
        ]} value={data.signUps
          ? 'open'
          : 'closed'} />
        <div class="form-actions">
          <button type="submit">{t('admin.site.settings.save')}</button>
        </div>
      </div>
      <p class="hint">{t('admin.site.settings.signUpsHint')}</p>
      {#if form?.scope === 'signUps' && 'error' in form}
        <p role="alert">{form.error}</p>
      {:else if form?.scope === 'signUps' && 'saved' in form}
        <p role="status">{t('space.saved')}</p>
      {/if}
    </form>
  </section>

  <section>
    <h2>{t('admin.site.settings.inForce')}</h2>
    <Pigeonholes holes={inForce} />
    <p class="muted from-env">{t('admin.site.settings.fromEnv')}</p>
  </section>
</main>

<style lang="scss">
  section {
    margin-bottom: 2.5rem;
  }

  .from-env {
    margin-top: 1rem;
  }
</style>
