<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import Stamp from '#lib/components/Stamp.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { MODES } from '#lib/look.ts'

  const { data, form }: PageProps = $props()
  const { t, formatDateRange } = useI18n()

  const visibilities = ['public', 'guests', 'private'] as const

  // Opened from the top of the page, and open again after a save that came back with an error
  let creating = $state(false)
  $effect(() => {
    if (form?.error)
      creating = true
  })
</script>

<svelte:head>
  <title>{t('admin.trips.title')}</title>
</svelte:head>

<main class="page">
  <header class="head">
    <h1>{t('admin.trips.title')}</h1>
    {#if !creating}
      <button type="button" onclick={() => creating = true}>{t('admin.trips.new')}</button>
    {/if}
  </header>

  {#if creating}
    <section class="new" aria-labelledby="new-trip">
      <h2 id="new-trip">{t('admin.trips.new')}</h2>
      <p class="hint">{t('admin.trips.newHint')}</p>
      <form method="POST" action="?/create" class="form">
        <label>
          {t('admin.trips.fields.title')}
          <input name="title" required value={form?.title ?? ''} />
        </label>
        <div class="dates">
          <label>
            {t('admin.trips.fields.startDate')}
            <input name="startDate" type="date" required value={form?.startDate ?? ''} />
          </label>
          <label>
            {t('admin.trips.fields.endDate')}
            <input name="endDate" type="date" value={form?.endDate ?? ''} />
          </label>
        </div>
        <div class="dates">
          <label>
            {t('admin.trips.fields.visibility')}
            <select name="visibility">
              {#each visibilities as visibility (visibility)}
                <option value={visibility} selected={visibility === (form?.visibility ?? 'guests')}>{t(`admin.trips.visibility.${visibility}`)}</option>
              {/each}
            </select>
          </label>
          <label>
            {t('admin.trips.fields.mode')}
            <select name="mode">
              <option value="" selected={!form?.mode}>{t('admin.trips.modeNone')}</option>
              {#each MODES as mode (mode)}
                <option value={mode} selected={mode === form?.mode}>{t(`look.modes.${mode}`)}</option>
              {/each}
            </select>
          </label>
        </div>
        <label>
          {t('admin.trips.fields.summary')}
          <textarea name="summary" rows="3">{form?.summary ?? ''}</textarea>
        </label>
        {#if form?.error}
          <p role="alert">{form.error}</p>
        {/if}
        <div class="actions">
          <button type="submit">{t('admin.trips.create')}</button>
          <button type="button" onclick={() => creating = false}>{t('trip.cancel')}</button>
        </div>
      </form>
    </section>
  {/if}

  {#if data.trips.length}
    <ul class="ledger">
      {#each data.trips as trip (trip.id)}
        <li>
          <a href={resolve('/admin/trips/[id]', {
            id: String(trip.id),
          })}>{trip.title}</a>,
          {formatDateRange(trip.startDate, trip.endDate)},
          {t('admin.trips.stopCount', { count: trip.stopCount })}
          <Stamp size="small" tone={trip.visibility === 'public'
            ? 'ink'
            : 'stamp'} tilt={-2}>{t(`admin.trips.visibility.${trip.visibility}`)}</Stamp>
        </li>
      {/each}
    </ul>
  {:else}
    <p>{t('admin.trips.empty')}</p>
  {/if}
</main>

<style lang="scss">
  .head {
    display: flex;
    flex-wrap: wrap;
    gap: 1rem;
    align-items: baseline;
    justify-content: space-between;
  }

  .new {
    margin: 0 0 2.5rem;
  }

  .hint {
    color: var(--ink-soft);
  }

  .dates {
    display: flex;
    flex-wrap: wrap;
    gap: 1rem;

    > label {
      flex: 1 1 12rem;
    }
  }

  .actions {
    display: flex;
    gap: 0.75rem;
  }
</style>
