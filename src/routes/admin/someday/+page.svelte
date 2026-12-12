<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import Empty from '#lib/components/Empty.svelte'
  import Flag from '#lib/components/Flag.svelte'
  import DateRange from '#lib/components/form/DateRange.svelte'
  import Either from '#lib/components/form/Either.svelte'
  import More from '#lib/components/form/More.svelte'
  import VisibilityChoice from '#lib/components/form/VisibilityChoice.svelte'
  import Where from '#lib/components/form/Where.svelte'
  import Person from '#lib/components/Person.svelte'
  import Postdate from '#lib/components/Postdate.svelte'
  import Stamp from '#lib/components/Stamp.svelte'
  import ToolGlyph from '#lib/components/ToolGlyph.svelte'
  import VisibilityStamp from '#lib/components/VisibilityStamp.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { narrower } from '#lib/visibility.ts'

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

<!-- Name and country up top, who sees it beside the button. The note and the map position fold away, since I mostly
     leave the map to the lookup -->
{#snippet destinationFields(values: { name?: string | null, country?: string | null, lat?: string | number | null, lng?: string | number | null, note?: string | null, visibility?: string | null }, creating: boolean, held: boolean, submit: string)}
  <div class="form-row">
    <label class="grow">
      {t('admin.someday.fields.name')}
      <input name="name" required value={values.name ?? ''} />
    </label>
    <label class="grow">
      {t('admin.someday.fields.country')}
      <input name="country" value={values.country ?? ''} />
    </label>
  </div>
  <More label={t('form.noteAndMap')} open={Boolean(values.note) || (held && Boolean(values.lat || values.lng))}>
    <label>
      {t('admin.someday.fields.note')}
      <textarea name="note" rows="2">{values.note ?? ''}</textarea>
    </label>
    <Where values={[values.lat, values.lng]} />
    {#if creating}
      <p class="hint">{t('admin.someday.coordinatesHint')}</p>
    {/if}
  </More>
  <div class="form-foot">
    <VisibilityChoice value={values.visibility || 'public'} />
    <div class="form-actions">
      <button type="submit">{submit}</button>
    </div>
  </div>
{/snippet}

<!-- Planning is one of two things: start a trip for the place, or tie it to one I already have. One shows at a time.
     A failed try comes back on the way it was sent from -->
{#snippet planForms(id: number, tripId: number | null, values: { tripId?: string, startDate?: string, endDate?: string, visibility?: string } | null)}
  {#snippet fresh()}
    <form method="POST" action="?/plan" class="form compact">
      <input type="hidden" name="id" value={id} />
      <DateRange legend={t('form.when')} from={{
        name: 'startDate',
        label: t('admin.trips.fields.startDate'),
        value: values?.startDate,
        required: true,
      }} to={{
        name: 'endDate',
        label: t('admin.trips.fields.endDate'),
        value: values?.endDate,
      }} />
      <div class="form-foot">
        <VisibilityChoice value={values?.visibility || 'guests'} />
        <div class="form-actions">
          <button type="submit">{t('admin.someday.createTrip')}</button>
        </div>
      </div>
    </form>
  {/snippet}

  {#if data.trips.length}
    {#snippet existing()}
      <form method="POST" action="?/plan" class="form compact">
        <input type="hidden" name="id" value={id} />
        <label class="bare visually-hidden" for="plan-trip-{id}">{t('admin.someday.fields.trip')}</label>
        <div class="joined">
          <select id="plan-trip-{id}" name="tripId" required>
            {#each data.trips as trip (trip.id)}
              <option value={trip.id} selected={String(trip.id) === String(values?.tripId ?? tripId ?? '')}>{trip.title}</option>
            {/each}
          </select>
          <button type="submit">{t('admin.someday.link')}</button>
        </div>
      </form>
    {/snippet}

    <Either name="plan-way-{id}" legend={t('admin.someday.planWith')} labels={[
      t('admin.someday.newTrip'),
      t('admin.someday.existingTrip'),
    ]} chosen={(values
      ? values.tripId
      : tripId !== null)
      ? 1
      : 0} first={fresh} second={existing} />
  {:else}
    {@render fresh()}
  {/if}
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
              <form method="POST" action="?/accept" class="form compact">
                <input type="hidden" name="id" value={suggestion.id} />
                <div class="form-row">
                  <label class="grow">
                    {t('admin.someday.fields.name')}
                    <input name="name" required value={values?.name ?? suggestion.place} />
                  </label>
                  <label class="grow">
                    {t('admin.someday.fields.country')}
                    <input name="country" value={values?.country ?? ''} />
                  </label>
                </div>
                <div class="form-foot">
                  <VisibilityChoice value={values?.visibility || 'guests'} />
                  <div class="form-actions">
                    <!-- Belongs to the decline form below, so both answers sit on one line -->
                    <button type="submit" form="decline-{suggestion.id}" class="quiet">{t('admin.someday.decline')}</button>
                    <button type="submit">{t('admin.someday.accept')}</button>
                  </div>
                </div>
              </form>
              <form method="POST" action="?/decline" id="decline-{suggestion.id}">
                <input type="hidden" name="id" value={suggestion.id} />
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
      {@render status('newDestination')}
      {@render destinationFields(failed('newDestination') ?? {}, true, true, t('admin.someday.create'))}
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
            <!-- A failed edit or plan shows its error inside the panel it came from, which stays open -->
            {#if !failed(scope)}
              {@render status(scope)}
            {/if}
            {#if !failed(planScope)}
              {@render status(planScope)}
            {/if}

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
              {#if failed(scope)}
                {@render status(scope)}
              {/if}
              <form method="POST" action="?/update" class="form compact">
                <input type="hidden" name="id" value={destination.id} />
                {@render destinationFields(failed(scope) ?? destination, false, Boolean(failed(scope)), t('admin.trips.save'))}
              </form>
            </details>
            <details class="card-panel" name="place-{destination.id}" open={Boolean(failed(planScope))}>
              <summary class="glyph-button card-tool" style:--slot={1} title={t('admin.someday.planPlace', { name })} aria-label={t('admin.someday.planPlace', { name })}>
                <ToolGlyph tool="plan" />
              </summary>
              {#if failed(planScope)}
                {@render status(planScope)}
              {/if}
              {@render planForms(destination.id, destination.tripId, failed(planScope))}
            </details>
          </li>
        {/each}
      </ul>
    {:else}
      <Empty glyph="pin" text={t('admin.someday.empty')}>{t('admin.someday.emptyAdd')}</Empty>
    {/if}
  </section>
</main>

<style lang="scss">
  @use 'styles/type';

  // ── The list ──

  .destinations {
    display: grid;
    gap: 0.75rem;

    p {
      margin: 0;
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

  // The error a panel's form came back with, at the top of the panel
  .card-panel > [role='alert'] {
    margin-bottom: 0.75rem;
    padding-left: 0.7rem;
    border-left: 2.5px solid var(--stamp);
  }

  // Why the stamp says less than the place was set to, in the margin under it
  .held {
    margin-bottom: 0.3rem;

    @include type.hint;
    color: var(--sepia);

    text-wrap: balance;
  }

  .plan-state {
    display: flex;
    gap: 0.45rem;
    align-items: baseline;

    @include type.label;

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

    @include type.hint;
    color: var(--sepia);
  }

  .suggested {
    margin-bottom: 1rem;

    .place {
      @include type.subheading;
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
