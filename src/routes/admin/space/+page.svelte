<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import Choice from '#lib/components/form/Choice.svelte'
  import HandleTag from '#lib/components/HandleTag.svelte'
  import Room from '#lib/components/Room.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { VISIBILITIES } from '#lib/visibility.ts'

  const { data, form }: PageProps = $props()
  const { t } = useI18n()

  const home = $derived(resolve('/[[space=space]]', { space: data.address ?? undefined }))

  // What the form sent back when it failed, else what's stored
  const shownTo = $derived(form?.scope === 'shownTo' && form.error
    ? { homes: form.homes ?? data.shownTo.homes, someday: form.someday ?? data.shownTo.someday }
    : data.shownTo)
</script>

{#snippet shownToChoice(name: 'homes' | 'someday', value: string)}
  <div class="shown">
    <Choice {name} legend={t(`admin.space.${name}`)} options={VISIBILITIES.map(visibility => ({
      value: visibility,
      label: t(`admin.space.choices.${visibility}`),
    }))} {value} />
    <p class="hint">{t(`admin.space.${name}Hint`)}</p>
  </div>
{/snippet}

<svelte:head>
  <title>{t('admin.space.title')}</title>
</svelte:head>

<main class="page">
  <h1>{t('admin.space.title')}</h1>

  <section>
    <h2>{t('admin.space.address')}</h2>
    <p class="address">
      <HandleTag handle="/{data.address ?? ''}" href={home} />
    </p>
    {#if !data.address}
      <p class="card-note">{t('admin.space.atRoot')}</p>
    {/if}
    {#if data.site}
      <p class="card-note">{t('admin.space.siteAddress')} <a href={resolve('/admin/site/settings')}>{t('admin.site.settings.title')}</a></p>
    {/if}
  </section>

  <section>
    <h2>{t('admin.space.shownTo')}</h2>
    <form method="POST" action="?/shownTo" class="form">
      {@render shownToChoice('homes', shownTo.homes)}
      {@render shownToChoice('someday', shownTo.someday)}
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
    <Room used={data.room.used} limit={data.room.limit} large />
  </section>

  {#if data.traveller && data.handle}
    <section>
      <h2>{t('space.manage')}</h2>
      <form method="POST" action="?/rename" class="form">
        <div class="field">
          <label for="space-handle">{t('space.handle')}</label>
          <div class="joined">
            <input id="space-handle" name="handle" required minlength="2" maxlength="30" pattern="[a-z0-9\-]+" autocomplete="off" value={form?.scope === 'space' && 'handle' in form
              ? form.handle
              : data.handle} />
            <button type="submit">{t('space.rename')}</button>
          </div>
        </div>
        <p class="hint">{t('space.handleHint')}</p>
        {#if form?.scope === 'space' && form.error}
          <p role="alert">{form.error}</p>
        {:else if form?.scope === 'space' && 'saved' in form}
          <p role="status">{t('space.saved')}</p>
        {/if}
      </form>
    </section>

    <!-- Can't be undone, so it stays folded away and wants the handle typed back -->
    <details class="delete" open={form?.scope === 'delete'}>
      <summary>{t('space.delete')}</summary>
      <form method="POST" action="?/delete" class="form">
        <p class="muted">{t('space.deleteIntro')}</p>
        <div class="field">
          <label for="space-delete">{t('space.typeHandle', { handle: data.handle })}</label>
          <div class="joined">
            <input id="space-delete" name="handle" required autocomplete="off" pattern={data.handle} />
            <button type="submit" class="danger">{t('space.deleteSubmit')}</button>
          </div>
        </div>
        {#if form?.scope === 'delete' && form.error}
          <p role="alert">{form.error}</p>
        {/if}
      </form>
    </details>
  {/if}
</main>

<style lang="scss">
  @use 'styles/type';

  section {
    margin-bottom: 2rem;
  }

  .address {
    margin: 0 0 0.75rem;

    @include type.subheading;
  }

  .shown {
    display: grid;
    gap: 0.35rem;

    .hint {
      margin: 0;
    }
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
