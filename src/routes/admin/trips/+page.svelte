<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import Empty from '#lib/components/Empty.svelte'
  import DateRange from '#lib/components/form/DateRange.svelte'
  import ModeChoice from '#lib/components/form/ModeChoice.svelte'
  import VisibilityChoice from '#lib/components/form/VisibilityChoice.svelte'
  import Postdate from '#lib/components/Postdate.svelte'
  import Tally from '#lib/components/Tally.svelte'
  import VisibilityStamp from '#lib/components/VisibilityStamp.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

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
    <!-- With no trips yet, the empty list below holds the button instead -->
    {#if !creating && data.trips.length}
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
        <DateRange legend={t('form.when')} from={{
          name: 'startDate',
          label: t('admin.trips.fields.startDate'),
          value: form?.startDate,
          required: true,
        }} to={{
          name: 'endDate',
          label: t('admin.trips.fields.endDate'),
          value: form?.endDate,
        }} />
        <ModeChoice value={form?.mode} />
        <label>
          {t('admin.trips.fields.summary')}
          <textarea name="summary" rows="3">{form?.summary ?? ''}</textarea>
        </label>
        {#if form?.error}
          <p role="alert">{form.error}</p>
        {/if}
        <div class="form-foot">
          <VisibilityChoice value={form?.visibility ?? 'guests'} />
          <div class="form-actions">
            <button type="button" onclick={() => creating = false}>{t('trip.cancel')}</button>
            <button type="submit">{t('admin.trips.create')}</button>
          </div>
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
    <Empty size="page" glyph="route" text={t('admin.trips.empty')}>
      {#if !creating}
        <button type="button" onclick={() => creating = true}>{t('admin.trips.new')}</button>
      {/if}
    </Empty>
  {/if}
</main>

<style lang="scss">
  @use 'styles/type';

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
    @include type.subheading;

    overflow-wrap: anywhere;
    text-wrap: balance;
  }
</style>
