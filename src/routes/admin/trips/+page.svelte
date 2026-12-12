<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import Postdate from '#lib/components/Postdate.svelte'
  import Tally from '#lib/components/Tally.svelte'
  import VisibilityStamp from '#lib/components/VisibilityStamp.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { MODES } from '#lib/look.ts'
  import { VISIBILITIES } from '#lib/visibility.ts'

  const { data, form }: PageProps = $props()
  const { t, formatDateRange } = useI18n()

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
              {#each VISIBILITIES as visibility (visibility)}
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
    <ul class="ledger trips">
      {#each data.trips as trip (trip.id)}
        <li>
          <div class="about">
            <div class="card-head">
              <a class="title" href={resolve('/admin/trips/[id]', {
                id: String(trip.id),
              })}>{trip.title}</a>
              <VisibilityStamp visibility={trip.visibility} />
            </div>
            <Postdate text={formatDateRange(trip.startDate, trip.endDate)} />
          </div>
          <Tally glyph="pin" figure={trip.stopCount} caption={t('admin.trips.stops')} stacked />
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

  // What the trip is and when on the left, how many stops it has standing on the right
  .trips > li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 1rem;
    align-items: center;
  }

  .about {
    display: grid;
    gap: 0.4rem;
    justify-items: start;
  }

  .title {
    font-weight: 600;
    overflow-wrap: anywhere;
    text-wrap: balance;
  }
</style>
