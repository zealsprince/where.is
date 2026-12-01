<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import Stamp from '#lib/components/Stamp.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  const { data, form }: PageProps = $props()
  const { t, formatDate } = useI18n()

  const waiting = $derived(data.suggestions.filter(suggestion => suggestion.status === 'pending'))
  const answered = $derived(data.suggestions.filter(suggestion => suggestion.status !== 'pending'))

  const visibilities = ['public', 'guests', 'private'] as const

  // Submitted values come back only when that form failed, otherwise the fields show what's stored
  const failed = (scope: string) => form?.scope === scope && form.error
    ? form
    : null
</script>

<svelte:head>
  <title>{t('admin.someday.title')}</title>
</svelte:head>

{#snippet status(scope: string)}
  {#if form?.scope === scope}
    {#if form.error}
      <p role="alert">{form.error}</p>
    {:else if form.saved}
      <p role="status">{t('admin.trips.saved')}</p>
      {#if form.geocodeFailed}
        <p role="status">{t('admin.trips.geocodeFailed')}</p>
      {/if}
    {/if}
  {/if}
{/snippet}

{#snippet visibilitySelect(value: string | null | undefined, fallback: string)}
  <label>
    {t('admin.trips.fields.visibility')}
    <select name="visibility">
      {#each visibilities as visibility (visibility)}
        <option value={visibility} selected={visibility === (value || fallback)}>{t(`admin.trips.visibility.${visibility}`)}</option>
      {/each}
    </select>
  </label>
{/snippet}

{#snippet destinationFields(values: { name?: string | null, country?: string | null, lat?: string | number | null, lng?: string | number | null, note?: string | null, visibility?: string | null }, creating: boolean)}
  <label>
    {t('admin.someday.fields.name')}
    <input name="name" required value={values.name ?? ''} />
  </label>
  <label>
    {t('admin.someday.fields.country')}
    <input name="country" value={values.country ?? ''} />
  </label>
  <label>
    {t('admin.trips.fields.lat')}
    <input name="lat" type="number" step="any" min="-90" max="90" value={values.lat ?? ''} />
  </label>
  <label>
    {t('admin.trips.fields.lng')}
    <input name="lng" type="number" step="any" min="-180" max="180" value={values.lng ?? ''} />
  </label>
  {#if creating}
    <small>{t('admin.someday.coordinatesHint')}</small>
  {/if}
  <label>
    {t('admin.someday.fields.note')}
    <textarea name="note" rows="2">{values.note ?? ''}</textarea>
  </label>
  {@render visibilitySelect(values.visibility, 'public')}
{/snippet}

{#snippet planForms(id: number, tripId: number | null, values: { tripId?: string, startDate?: string, endDate?: string, visibility?: string })}
  {#if data.trips.length}
    <h3>{t('admin.someday.existingTrip')}</h3>
    <form method="POST" action="?/plan" class="form">
      <input type="hidden" name="id" value={id} />
      <label>
        {t('admin.someday.fields.trip')}
        <select name="tripId" required>
          {#each data.trips as trip (trip.id)}
            <option value={trip.id} selected={String(trip.id) === String(values.tripId ?? tripId ?? '')}>{trip.title}</option>
          {/each}
        </select>
      </label>
      <button type="submit">{t('admin.someday.link')}</button>
    </form>
  {/if}
  <h3>{t('admin.someday.newTrip')}</h3>
  <form method="POST" action="?/plan" class="form">
    <input type="hidden" name="id" value={id} />
    <label>
      {t('admin.trips.fields.startDate')}
      <input name="startDate" type="date" required value={values.startDate ?? ''} />
    </label>
    <label>
      {t('admin.trips.fields.endDate')}
      <input name="endDate" type="date" value={values.endDate ?? ''} />
    </label>
    {@render visibilitySelect(values.visibility, 'guests')}
    <button type="submit">{t('admin.someday.createTrip')}</button>
  </form>
{/snippet}

<main class="page split">
  <h1>{t('admin.someday.title')}</h1>

  {#if data.suggestions.length}
    <!-- Not a section, so it runs the full width above the two columns -->
    <div class="suggested">
      <h2>{t('admin.someday.suggestions')}</h2>
      {#if form?.scope === 'suggestions' && form.accepted}
        <p role="status">{t('admin.someday.accepted')}</p>
      {/if}

      {#if waiting.length}
        <ul class="ledger">
          {#each waiting as suggestion (suggestion.id)}
            {@const scope = `suggestion-${suggestion.id}`}
            {@const values = failed(scope)}
            <li>
              <strong>{suggestion.place}</strong>
              {#if suggestion.together}
                <Stamp size="small" tilt={-2}>{t('admin.someday.together')}</Stamp>
              {/if}
              <br />
              <span class="muted">{t('admin.someday.suggestedBy', {
                who: suggestion.name ?? suggestion.email,
                date: formatDate(suggestion.createdAt.slice(0, 10)),
              })}</span>
              {@render status(scope)}

              <!-- What they typed is a start. The place it becomes is mine to name -->
              <form method="POST" action="?/accept" class="form">
                <input type="hidden" name="id" value={suggestion.id} />
                <label>
                  {t('admin.someday.fields.name')}
                  <input name="name" required value={values?.name ?? suggestion.place} />
                </label>
                <label>
                  {t('admin.someday.fields.country')}
                  <input name="country" value={values?.country ?? ''} />
                </label>
                {@render visibilitySelect(values?.visibility, 'guests')}
                <button type="submit">{t('admin.someday.accept')}</button>
              </form>
              <form method="POST" action="?/decline">
                <input type="hidden" name="id" value={suggestion.id} />
                <button type="submit">{t('admin.someday.decline')}</button>
              </form>
            </li>
          {/each}
        </ul>
      {/if}

      {#if answered.length}
        <details>
          <summary>{t('admin.someday.earlier')}</summary>
          <ul>
            {#each answered as suggestion (suggestion.id)}
              <li>
                {suggestion.destinationName ?? suggestion.place},
                {suggestion.name ?? suggestion.email}:
                {t(suggestion.status === 'accepted'
                  ? 'admin.someday.added'
                  : 'admin.someday.passed')}
              </li>
            {/each}
          </ul>
        </details>
      {/if}
    </div>
  {/if}

  <section>
    <h2>{t('admin.someday.new')}</h2>
    <form method="POST" action="?/create" class="form">
      {@render destinationFields(failed('newDestination') ?? {}, true)}
      {@render status('newDestination')}
      <button type="submit">{t('admin.someday.create')}</button>
    </form>
  </section>

  <section>
    <h2>{t('admin.someday.all')}</h2>
    {#if data.destinations.length}
      <ul class="ledger destinations">
        {#each data.destinations as destination (destination.id)}
          {@const scope = `destination-${destination.id}`}
          {@const planScope = `plan-${destination.id}`}
          <li>
            <strong>{destination.name}</strong>{#if destination.country}, {destination.country}{/if}
            <Stamp size="small" tone={destination.visibility === 'public'
              ? 'ink'
              : 'stamp'} tilt={-2}>{t(`admin.trips.visibility.${destination.visibility}`)}</Stamp>
            <br />
            {#if destination.tripId !== null}
              {t('admin.someday.planned')}
              <a href={resolve('/admin/trips/[id]', {
                id: String(destination.tripId),
              })}>{destination.tripTitle}</a>
            {:else}
              {t('admin.someday.notPlanned')}
            {/if}
            {#if destination.note}
              <br />{destination.note}
            {/if}
            {@render status(scope)}
            {@render status(planScope)}
            <form method="POST" action="?/delete">
              <input type="hidden" name="id" value={destination.id} />
              <button type="submit">{t('admin.trips.delete')}</button>
            </form>
            <details open={Boolean(failed(scope))}>
              <summary>{t('admin.trips.edit')}</summary>
              <form method="POST" action="?/update" class="form">
                <input type="hidden" name="id" value={destination.id} />
                {@render destinationFields(failed(scope) ?? destination, false)}
                <button type="submit">{t('admin.trips.save')}</button>
              </form>
            </details>
            <details open={Boolean(failed(planScope))}>
              <summary>{t('admin.someday.plan')}</summary>
              {@render planForms(destination.id, destination.tripId, failed(planScope) ?? {})}
            </details>
          </li>
        {/each}
      </ul>
    {:else}
      <p>{t('admin.someday.empty')}</p>
    {/if}
  </section>
</main>

<style lang="scss">
  .destinations {
    display: grid;
    gap: 1.25rem;

    form {
      margin-top: 0.5rem;
    }
  }

  .suggested {
    margin-bottom: 1rem;

    .ledger {
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 20rem), 1fr));
      align-items: start;
    }

    form {
      margin-top: 0.75rem;
    }
  }
</style>
