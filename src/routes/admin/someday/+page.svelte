<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import Flag from '#lib/components/Flag.svelte'
  import Person from '#lib/components/Person.svelte'
  import Postdate from '#lib/components/Postdate.svelte'
  import Stamp from '#lib/components/Stamp.svelte'
  import ToolGlyph from '#lib/components/ToolGlyph.svelte'
  import VisibilityStamp from '#lib/components/VisibilityStamp.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { narrower, VISIBILITIES } from '#lib/visibility.ts'

  const { data, form }: PageProps = $props()
  const { t, formatDate } = useI18n()

  const waiting = $derived(data.suggestions.filter(suggestion => suggestion.status === 'pending'))
  const answered = $derived(data.suggestions.filter(suggestion => suggestion.status !== 'pending'))

  // Submitted values come back only when that form failed, otherwise the fields show what's stored
  const failed = (scope: string) => form?.scope === scope && form.error
    ? form
    : null

  function confirmDelete(event: SubmitEvent, name: string) {
    // eslint-disable-next-line no-alert -- a native prompt is enough to guard a delete
    if (!confirm(t('admin.someday.confirmDelete', { name })))
      event.preventDefault()
  }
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
      {#each VISIBILITIES as visibility (visibility)}
        <option value={visibility} selected={visibility === (value || fallback)}>{t(`admin.trips.visibility.${visibility}`)}</option>
      {/each}
    </select>
  </label>
{/snippet}

{#snippet destinationFields(values: { name?: string | null, country?: string | null, lat?: string | number | null, lng?: string | number | null, note?: string | null, visibility?: string | null }, creating: boolean)}
  <div class="pair">
    <label>
      {t('admin.someday.fields.name')}
      <input name="name" required value={values.name ?? ''} />
    </label>
    <label>
      {t('admin.someday.fields.country')}
      <input name="country" value={values.country ?? ''} />
    </label>
  </div>
  <div class="pair">
    <label>
      {t('admin.trips.fields.lat')}
      <input name="lat" type="number" step="any" min="-90" max="90" value={values.lat ?? ''} />
    </label>
    <label>
      {t('admin.trips.fields.lng')}
      <input name="lng" type="number" step="any" min="-180" max="180" value={values.lng ?? ''} />
    </label>
  </div>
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
    <form method="POST" action="?/plan" class="line">
      <input type="hidden" name="id" value={id} />
      <label class="grow">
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
  <form method="POST" action="?/plan" class="line">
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
              <div class="card-head">
                <strong class="place">{suggestion.place}</strong>
                {#if suggestion.together}
                  <Stamp size="small" tilt={-2}>{t('admin.someday.together')}</Stamp>
                {/if}
              </div>
              <div class="card-head by">
                <Person name={suggestion.name} email={suggestion.email} />
                <Postdate text={formatDate(suggestion.createdAt)} datetime={suggestion.createdAt} />
              </div>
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
          {@const name = destination.name}
          <!-- Edit and plan stay details, so they open without scripts. They share a name, so opening one shuts the other -->
          <li style:--tools={3}>
            <div class="head">
              <p class="place">
                <strong>{name}</strong>{#if destination.country}, {destination.country}<Flag country={destination.country} />{/if}
              </p>
              <!-- The stamp says who actually sees it, so one my space settings hold back never claims more -->
              <VisibilityStamp visibility={narrower(destination.visibility, data.ceiling)} />
            </div>
            {#if narrower(destination.visibility, data.ceiling) !== destination.visibility}
              <p class="held">{t('admin.someday.heldBack', {
                own: t(`admin.trips.visibility.${destination.visibility}`),
              })} <a href={resolve('/admin/space')}>{t('admin.someday.heldBackBy')}</a></p>
            {/if}
            <p class="plan-state" class:planned={destination.tripId !== null}>
              <ToolGlyph tool="plan" />
              {#if destination.tripId !== null}
                <span>{t('admin.someday.planned')}
                  <a href={resolve('/admin/trips/[id]', {
                    id: String(destination.tripId),
                  })}>{destination.tripTitle}</a></span>
              {:else}
                <span>{t('admin.someday.notPlanned')}</span>
              {/if}
            </p>
            {#if destination.note}
              <p class="note">{destination.note}</p>
            {/if}
            {@render status(scope)}
            {@render status(planScope)}

            <form method="POST" action="?/delete" class="card-tool" onsubmit={event => confirmDelete(event, name)}>
              <input type="hidden" name="id" value={destination.id} />
              <button type="submit" class="glyph-button danger" title={t('admin.someday.deletePlace', { name })} aria-label={t('admin.someday.deletePlace', { name })}>
                <ToolGlyph tool="remove" />
              </button>
            </form>
            <details class="card-panel" name="place-{destination.id}" open={Boolean(failed(scope))}>
              <summary class="glyph-button card-tool" style:--slot={2} title={t('admin.someday.editPlace', { name })} aria-label={t('admin.someday.editPlace', { name })}>
                <ToolGlyph tool="edit" />
              </summary>
              <form method="POST" action="?/update" class="form">
                <input type="hidden" name="id" value={destination.id} />
                {@render destinationFields(failed(scope) ?? destination, false)}
                <button type="submit">{t('admin.trips.save')}</button>
              </form>
            </details>
            <details class="card-panel" name="place-{destination.id}" open={Boolean(failed(planScope))}>
              <summary class="glyph-button card-tool" style:--slot={1} title={t('admin.someday.planPlace', { name })} aria-label={t('admin.someday.planPlace', { name })}>
                <ToolGlyph tool="plan" />
              </summary>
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
  // Two short fields side by side, stacking when the column gets narrow
  .pair {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 11rem), 1fr));
    gap: 0.75rem;
  }

  // A form on one line: its fields and its button, wrapping as it has to
  .line {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 0.75rem;
    align-items: end;

    label {
      display: grid;
      gap: 0.25rem;
    }

    .grow {
      flex: 1 1 12rem;
    }
  }

  // ── The list ──

  .destinations {
    display: grid;
    gap: 0.75rem;

    p {
      margin: 0;
    }

    h3 {
      margin: 0.25rem 0 0.5rem;
      font-size: 0.95rem;
    }

    .line + h3 {
      margin-top: 1rem;
    }
  }

  .head {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.6rem;
    align-items: center;
  }

  .head {
    margin-bottom: 0.35rem;
  }

  // Why the stamp says less than the place was set to, in the margin under it
  .held {
    margin-bottom: 0.3rem;
    color: var(--sepia);
    font-size: 0.85rem;
    font-style: italic;
    text-wrap: balance;
  }

  .plan-state {
    display: flex;
    gap: 0.45rem;
    align-items: baseline;
    color: var(--sepia);
    font-family: var(--font-type);
    font-size: 0.85rem;

    :global(.tool-glyph) {
      flex: none;
      align-self: center;
    }

    span {
      text-wrap: balance;
    }

    &.planned {
      color: var(--ink);
    }
  }

  .destinations .note {
    margin-top: 0.2rem;
    color: var(--sepia);
    font-style: italic;
  }

  .suggested {
    margin-bottom: 1rem;

    .place {
      font-size: 1.1rem;
    }

    .by {
      margin-top: 0.6rem;
    }

    .ledger {
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 20rem), 1fr));
      align-items: start;
    }

    form {
      margin-top: 0.75rem;
    }
  }
</style>
