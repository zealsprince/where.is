<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import Stamp from '#lib/components/Stamp.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { photoUrl, thumbSize } from '#lib/photos.ts'

  const { data, form }: PageProps = $props()
  const { t, formatDate, formatDateRange } = useI18n()

  const visibilities = ['public', 'guests', 'private'] as const

  // Submitted values come back only when that form failed, otherwise the fields show what's stored
  const failed = (scope: string) => form?.scope === scope && form.error
    ? form
    : null

  const stopName = (id: number | null) => data.stops.find(stop => stop.id === id)?.name

  function confirmDelete(event: SubmitEvent) {
    // eslint-disable-next-line no-alert -- a native prompt is enough to guard the cascade
    if (!confirm(t('admin.trips.confirmDelete')))
      event.preventDefault()
  }
</script>

<svelte:head>
  <title>{data.trip.title}</title>
</svelte:head>

{#snippet status(scope: string)}
  {#if form?.scope === scope}
    {#if form.error}
      <p role="alert">{form.error}</p>
    {:else if form.failures?.length}
      {#if form.added}
        <p role="status">{t('admin.trips.photosAdded', { count: form.added })}</p>
      {/if}
      <div role="alert">
        <p>{t('admin.trips.photosFailed')}</p>
        <ul>
          {#each form.failures as failure, index (index)}
            <li>{failure.name}: {failure.error}</li>
          {/each}
        </ul>
      </div>
    {:else if form.added}
      <p role="status">{t('admin.trips.photosAdded', { count: form.added })}</p>
    {:else if form.geocodeFailed}
      <p role="status">{t('admin.trips.geocodeFailed')}</p>
    {:else if form.saved}
      <p role="status">{t('admin.trips.saved')}</p>
    {/if}
  {/if}
{/snippet}

{#snippet stopFields(values: { name?: string | null, country?: string | null, lat?: string | number | null, lng?: string | number | null, arriveOn?: string | null, departOn?: string | null, note?: string | null })}
  <label style="display: grid; gap: 0.25rem;">
    {t('admin.trips.fields.name')}
    <input name="name" required value={values.name ?? ''} />
  </label>
  <label style="display: grid; gap: 0.25rem;">
    {t('admin.trips.fields.country')}
    <input name="country" value={values.country ?? ''} />
  </label>
  <label style="display: grid; gap: 0.25rem;">
    {t('admin.trips.fields.lat')}
    <input name="lat" type="number" step="any" min="-90" max="90" value={values.lat ?? ''} />
  </label>
  <label style="display: grid; gap: 0.25rem;">
    {t('admin.trips.fields.lng')}
    <input name="lng" type="number" step="any" min="-180" max="180" value={values.lng ?? ''} />
  </label>
  <label style="display: grid; gap: 0.25rem;">
    {t('admin.trips.fields.arriveOn')}
    <input name="arriveOn" type="date" value={values.arriveOn ?? ''} />
  </label>
  <label style="display: grid; gap: 0.25rem;">
    {t('admin.trips.fields.departOn')}
    <input name="departOn" type="date" value={values.departOn ?? ''} />
  </label>
  <label style="display: grid; gap: 0.25rem;">
    {t('admin.trips.fields.note')}
    <textarea name="note" rows="2">{values.note ?? ''}</textarea>
  </label>
{/snippet}

{#snippet stopSelect(selected: string | number | null | undefined, label: string)}
  <label style="display: grid; gap: 0.25rem;">
    {label}
    <select name="stopId">
      <option value="" selected={!selected}>{t('admin.trips.noStop')}</option>
      {#each data.stops as stop (stop.id)}
        <option value={stop.id} selected={String(stop.id) === String(selected ?? '')}>{stop.name}</option>
      {/each}
    </select>
  </label>
{/snippet}

{#snippet photoFields(values: { caption?: string | null, stopId?: string | number | null })}
  <label style="display: grid; gap: 0.25rem;">
    {t('admin.trips.fields.caption')}
    <input name="caption" value={values.caption ?? ''} />
  </label>
  {@render stopSelect(values.stopId, t('admin.trips.fields.stop'))}
{/snippet}

{#snippet entryFields(values: { date?: string | null, title?: string | null, stopId?: string | number | null, body?: string | null })}
  <label style="display: grid; gap: 0.25rem;">
    {t('admin.trips.fields.date')}
    <input name="date" type="date" required value={values.date ?? ''} />
  </label>
  <label style="display: grid; gap: 0.25rem;">
    {t('admin.trips.fields.entryTitle')}
    <input name="title" value={values.title ?? ''} />
  </label>
  {@render stopSelect(values.stopId, t('admin.trips.fields.stop'))}
  <label style="display: grid; gap: 0.25rem;">
    {t('admin.trips.fields.body')}
    <textarea name="body" rows="6" required>{values.body ?? ''}</textarea>
  </label>
{/snippet}

<main class="page">
  <p><a href={resolve('/admin/trips')}>{t('admin.trips.back')}</a></p>
  <h1>{data.trip.title}</h1>
  <p>
    <Stamp size="small" tone={data.trip.visibility === 'public'
      ? 'ink'
      : 'stamp'} tilt={-2}>{t(`admin.trips.visibility.${data.trip.visibility}`)}</Stamp>
    <a href={resolve('/trips/[slug]', { slug: data.trip.slug })}>{t('admin.trips.viewPublic')}</a>
  </p>

  <section>
    <h2>{t('admin.trips.trip')}</h2>
    <form method="POST" action="?/saveTrip" style="display: grid; gap: 0.75rem;">
      <label style="display: grid; gap: 0.25rem;">
        {t('admin.trips.fields.title')}
        <input name="title" required value={failed('trip')?.title ?? data.trip.title} />
      </label>
      <label style="display: grid; gap: 0.25rem;">
        {t('admin.trips.fields.slug')}
        <input name="slug" required value={failed('trip')?.slug ?? data.trip.slug} />
      </label>
      <label style="display: grid; gap: 0.25rem;">
        {t('admin.trips.fields.summary')}
        <textarea name="summary" rows="3">{failed('trip')?.summary ?? data.trip.summary ?? ''}</textarea>
      </label>
      <label style="display: grid; gap: 0.25rem;">
        {t('admin.trips.fields.startDate')}
        <input name="startDate" type="date" required value={failed('trip')?.startDate ?? data.trip.startDate} />
      </label>
      <label style="display: grid; gap: 0.25rem;">
        {t('admin.trips.fields.endDate')}
        <input name="endDate" type="date" value={failed('trip')?.endDate ?? data.trip.endDate ?? ''} />
      </label>
      <label style="display: grid; gap: 0.25rem;">
        {t('admin.trips.fields.visibility')}
        <select name="visibility">
          {#each visibilities as visibility (visibility)}
            <option value={visibility} selected={visibility === (failed('trip')?.visibility ?? data.trip.visibility)}>{t(`admin.trips.visibility.${visibility}`)}</option>
          {/each}
        </select>
      </label>
      {@render status('trip')}
      <button type="submit">{t('admin.trips.save')}</button>
    </form>
    <form method="POST" action="?/deleteTrip" onsubmit={confirmDelete} style="margin-top: 0.75rem;">
      <button type="submit">{t('admin.trips.delete')}</button>
    </form>
  </section>

  <section>
    <h2>{t('admin.trips.stops')}</h2>
    {#if data.stops.length}
      <ol>
        {#each data.stops as stop, index (stop.id)}
          {@const scope = `stop-${stop.id}`}
          <li>
            <strong>{stop.name}</strong>{#if stop.country}, {stop.country}{/if}
            {#if stop.lat !== null && stop.lng !== null}
              ({stop.lat}, {stop.lng})
            {/if}
            {#if stop.arriveOn || stop.departOn}
              <br />{formatDateRange(stop.arriveOn, stop.departOn)}
            {/if}
            {#if stop.note}
              <br />{stop.note}
            {/if}
            {@render status(scope)}
            <form method="POST" action="?/moveStop" style="display: inline;">
              <input type="hidden" name="id" value={stop.id} />
              <button type="submit" name="direction" value="up" disabled={index === 0}>{t('admin.trips.up')}</button>
              <button type="submit" name="direction" value="down" disabled={index === data.stops.length - 1}>{t('admin.trips.down')}</button>
            </form>
            <form method="POST" action="?/deleteStop" style="display: inline;">
              <input type="hidden" name="id" value={stop.id} />
              <button type="submit">{t('admin.trips.delete')}</button>
            </form>
            <details open={Boolean(failed(scope))}>
              <summary>{t('admin.trips.edit')}</summary>
              <form method="POST" action="?/updateStop" style="display: grid; gap: 0.75rem;">
                <input type="hidden" name="id" value={stop.id} />
                {@render stopFields(failed(scope) ?? stop)}
                <button type="submit">{t('admin.trips.save')}</button>
              </form>
            </details>
          </li>
        {/each}
      </ol>
    {:else}
      <p>{t('admin.trips.noStops')}</p>
    {/if}

    <h3>{t('admin.trips.addStop')}</h3>
    <form method="POST" action="?/addStop" style="display: grid; gap: 0.75rem;">
      {@render stopFields(failed('newStop') ?? {})}
      {@render status('newStop')}
      <button type="submit">{t('admin.trips.addStop')}</button>
    </form>
  </section>

  <section>
    <h2>{t('admin.trips.journal')}</h2>
    {#if data.entries.length}
      <ul>
        {#each data.entries as entry (entry.id)}
          {@const scope = `entry-${entry.id}`}
          <li>
            <strong><time datetime={entry.date}>{formatDate(entry.date)}</time>{#if entry.title}, {entry.title}{/if}</strong>
            {#if entry.stopId}
              ({stopName(entry.stopId)})
            {/if}
            <p style="white-space: pre-wrap;">{entry.body}</p>
            {@render status(scope)}
            <form method="POST" action="?/deleteEntry" style="display: inline;">
              <input type="hidden" name="id" value={entry.id} />
              <button type="submit">{t('admin.trips.delete')}</button>
            </form>
            <details open={Boolean(failed(scope))}>
              <summary>{t('admin.trips.edit')}</summary>
              <form method="POST" action="?/updateEntry" style="display: grid; gap: 0.75rem;">
                <input type="hidden" name="id" value={entry.id} />
                {@render entryFields(failed(scope) ?? entry)}
                <button type="submit">{t('admin.trips.save')}</button>
              </form>
            </details>
          </li>
        {/each}
      </ul>
    {:else}
      <p>{t('admin.trips.noEntries')}</p>
    {/if}

    <h3>{t('admin.trips.addEntry')}</h3>
    <form method="POST" action="?/addEntry" style="display: grid; gap: 0.75rem;">
      {@render entryFields(failed('newEntry') ?? {})}
      {@render status('newEntry')}
      <button type="submit">{t('admin.trips.addEntry')}</button>
    </form>
  </section>

  <section>
    <h2>{t('admin.trips.photos')}</h2>
    {#if data.photos.length}
      <ol style="display: grid; grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr)); gap: 1rem; list-style: none; padding: 0;">
        {#each data.photos as photo, index (photo.id)}
          {@const scope = `photo-${photo.id}`}
          {@const size = thumbSize(photo)}
          <li>
            <img src={photoUrl(photo.id, 'thumb')} alt={photo.caption ?? ''} loading="lazy" width={size.width} height={size.height} style="max-width: 100%; height: auto;" />
            {#if photo.caption}
              <p>{photo.caption}</p>
            {/if}
            {#if photo.stopName}
              <p>({photo.stopName})</p>
            {/if}
            {@render status(scope)}
            <form method="POST" action="?/movePhoto" style="display: inline;">
              <input type="hidden" name="id" value={photo.id} />
              <button type="submit" name="direction" value="up" disabled={index === 0}>{t('admin.trips.up')}</button>
              <button type="submit" name="direction" value="down" disabled={index === data.photos.length - 1}>{t('admin.trips.down')}</button>
            </form>
            <form method="POST" action="?/deletePhoto" style="display: inline;">
              <input type="hidden" name="id" value={photo.id} />
              <button type="submit">{t('admin.trips.delete')}</button>
            </form>
            <details open={Boolean(failed(scope))}>
              <summary>{t('admin.trips.edit')}</summary>
              <form method="POST" action="?/updatePhoto" style="display: grid; gap: 0.75rem;">
                <input type="hidden" name="id" value={photo.id} />
                {@render photoFields(failed(scope) ?? photo)}
                <button type="submit">{t('admin.trips.save')}</button>
              </form>
            </details>
          </li>
        {/each}
      </ol>
    {:else}
      <p>{t('admin.trips.noPhotos')}</p>
    {/if}

    <h3>{t('admin.trips.addPhotos')}</h3>
    <form method="POST" action="?/addPhotos" enctype="multipart/form-data" style="display: grid; gap: 0.75rem;">
      <label style="display: grid; gap: 0.25rem;">
        {t('admin.trips.fields.photos')}
        <input type="file" name="photos" accept="image/jpeg,image/png,image/webp" multiple required />
        <small>{t('admin.trips.photosHint')}</small>
      </label>
      {@render stopSelect(null, t('admin.trips.fields.photoStop'))}
      {@render status('newPhotos')}
      <button type="submit">{t('admin.trips.addPhotos')}</button>
    </form>
  </section>
</main>
