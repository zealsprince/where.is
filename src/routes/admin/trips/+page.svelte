<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import Stamp from '#lib/components/Stamp.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  const { data, form }: PageProps = $props()
  const { t, formatDateRange } = useI18n()

  const visibilities = ['public', 'guests', 'private'] as const
</script>

<svelte:head>
  <title>{t('admin.trips.title')}</title>
</svelte:head>

<main class="page">
  <h1>{t('admin.trips.title')}</h1>

  {#if data.trips.length}
    <ul>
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

  <h2>{t('admin.trips.new')}</h2>
  <form method="POST" action="?/create" style="display: grid; gap: 0.75rem;">
    <label style="display: grid; gap: 0.25rem;">
      {t('admin.trips.fields.title')}
      <input name="title" required value={form?.title ?? ''} />
    </label>
    <label style="display: grid; gap: 0.25rem;">
      {t('admin.trips.fields.startDate')}
      <input name="startDate" type="date" required value={form?.startDate ?? ''} />
    </label>
    <label style="display: grid; gap: 0.25rem;">
      {t('admin.trips.fields.endDate')}
      <input name="endDate" type="date" value={form?.endDate ?? ''} />
    </label>
    <label style="display: grid; gap: 0.25rem;">
      {t('admin.trips.fields.visibility')}
      <select name="visibility">
        {#each visibilities as visibility (visibility)}
          <option value={visibility} selected={visibility === (form?.visibility ?? 'guests')}>{t(`admin.trips.visibility.${visibility}`)}</option>
        {/each}
      </select>
    </label>
    <label style="display: grid; gap: 0.25rem;">
      {t('admin.trips.fields.summary')}
      <textarea name="summary" rows="3">{form?.summary ?? ''}</textarea>
    </label>
    {#if form?.error}
      <p role="alert">{form.error}</p>
    {/if}
    <button type="submit">{t('admin.trips.create')}</button>
  </form>
</main>
