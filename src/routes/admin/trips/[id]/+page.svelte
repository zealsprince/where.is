<script lang="ts">
  import type { SubmitFunction } from '$app/forms'
  import type { Mode } from '#lib/look.ts'
  import type { PageProps } from './$types'
  import { enhance } from '$app/forms'
  import { resolve } from '$app/paths'
  import { page } from '$app/state'
  import { act } from '#lib/act.ts'
  import Empty from '#lib/components/Empty.svelte'
  import Flag from '#lib/components/Flag.svelte'
  import Choice from '#lib/components/form/Choice.svelte'
  import MetadataChoice from '#lib/components/form/MetadataChoice.svelte'
  import ModeChoice from '#lib/components/form/ModeChoice.svelte'
  import More from '#lib/components/form/More.svelte'
  import PhotoDetails from '#lib/components/form/PhotoDetails.svelte'
  import VisibilityChoice from '#lib/components/form/VisibilityChoice.svelte'
  import Where from '#lib/components/form/Where.svelte'
  import ModeGlyph from '#lib/components/postal/ModeGlyph.svelte'
  import ToolGlyph from '#lib/components/ToolGlyph.svelte'
  import TripStamp from '#lib/components/TripStamp.svelte'
  import VisibilityFilter from '#lib/components/VisibilityFilter.svelte'
  import VisibilityStamp from '#lib/components/VisibilityStamp.svelte'
  import { sortable } from '#lib/drag.ts'
  import { useI18n } from '#lib/i18n/context.ts'
  import { placeEntries } from '#lib/itinerary.ts'
  import { INK_NAMES, isMode, STAMP_SHAPES, tripLook } from '#lib/look.ts'
  import { stopNumbers } from '#lib/map/bounds.ts'
  import { photoUrl } from '#lib/photos.ts'
  import { MEMBER_KINDS, PHOTO_VISIBILITIES } from '#lib/visibility.ts'

  type Leg = PageProps['data']['legs'][number]
  type Place = PageProps['data']['home']['from']

  const { data, form }: PageProps = $props()
  const { t, formatDate, formatDateRange } = useI18n()

  const SEGMENT_NAMES = ['out', 'arrive', 'back'] as const

  // Submitted values come back only when that form failed, otherwise the fields show what's stored. Every field comes
  // back as text, whichever form it was
  const failed = (scope: string) => form?.scope === scope && form.error
    ? form as Partial<Record<string, string>>
    : null

  // One form open at a time, by its scope: the settings, one leg, day trip, pin or photo, or one of the adds
  let editing = $state<string | null>(null)
  // Which photos the list shows by who sees them, null for all of them
  let seenBy = $state<string | null>(null)
  const toggle = (scope: string) => editing = editing === scope
    ? null
    : scope

  // Saves land without a reload, so the page stays where I was. One that went through closes its form, one that
  // didn't keeps it open with the error above it
  const closeOnSave: SubmitFunction = () => async ({ result, update }) => {
    await update({ reset: false })
    if (result.type === 'success')
      editing = null
  }

  const tripPage = $derived(resolve('/[[space=space]]/trips/[slug]', { space: data.space, slug: data.trip.slug }))
  // Shown as the address it is. resolve() gives a relative path while the page renders on the server
  const tripAddress = $derived(new URL(tripPage, page.url.href).pathname)

  // The pickers start on what's stored and the stamp in the header follows as I click, before anything is saved
  let ink = $derived(failed('trip')?.ink ?? data.trip.ink ?? '')
  let stamp = $derived(failed('trip')?.stamp ?? data.trip.stamp ?? '')
  const look = $derived(tripLook({
    id: data.trip.id,
    ink,
    stamp,
    mode: data.trip.mode,
  }))

  // A base has no number, so the stops count up past it
  const numbers = $derived(stopNumbers(data.stops))

  // Placed the way the trip page places them, so the counts here match what I'll find there
  const placed = $derived(placeEntries(data.entries, data.stops))
  const entryStop = $derived(new Map([...placed.byStop].flatMap(([stopId, entries]) => entries.map(entry => [entry.id, stopId] as const))))

  // A photo counts at its own stop, or failing that at the stop its entry sits under
  const photoStop = (photo: { stopId: number | null, entryId: number | null }) => photo.stopId ?? (photo.entryId === null
    ? null
    : entryStop.get(photo.entryId)) ?? null
  const photosAt = $derived(data.photos.reduce((counts, photo) => {
    const stopId = photoStop(photo)
    return counts.set(stopId, (counts.get(stopId) ?? 0) + 1)
  }, new Map<number | null, number>()))

  const legsIn = (segment: Leg['segment'], stopId: number | null = null) =>
    data.legs.filter(leg => leg.segment === segment && leg.stopId === stopId)

  const entryLabel = (entry: { date: string, title: string | null }) => entry.title
    ? `${formatDate(entry.date)}: ${entry.title}`
    : formatDate(entry.date)

  // On the button and not the form: enhance sends the form whatever a submit listener says
  function confirmRemoveMember(event: MouseEvent, who: string) {
    // eslint-disable-next-line no-alert -- a native prompt is enough to guard taking someone off
    if (!confirm(t('admin.trips.members.confirmRemove', { who })))
      event.preventDefault()
  }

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
        <ul class="failures">
          {#each form.failures as failure, index (index)}
            <li>{failure.name}: {failure.error}</li>
          {/each}
        </ul>
      </div>
    {:else if form.added}
      <p role="status">{t('admin.trips.photosAdded', { count: form.added })}</p>
    {:else if form.saved}
      <p role="status">{t('admin.trips.saved')}</p>
    {/if}
  {/if}
{/snippet}

<!-- The quiet buttons on a row: open its form, and move it among its neighbours when it has any -->
{#snippet tools(scope: string, move: string, id: number, index: number, count: number)}
  <span class="tools">
    <button type="button" class="glyph-button" aria-expanded={editing === scope} title={t('admin.trips.edit')} aria-label={t('admin.trips.edit')} onclick={() => toggle(scope)}>
      <ToolGlyph tool="edit" />
    </button>
    {#if count > 1}
      <form method="POST" action={move} use:enhance>
        <input type="hidden" name="id" value={id} />
        <button type="submit" class="glyph-button" name="direction" value="up" disabled={index === 0} title={t('admin.trips.up')} aria-label={t('admin.trips.up')}>
          <ToolGlyph tool="up" />
        </button>
        <button type="submit" class="glyph-button" name="direction" value="down" disabled={index === count - 1} title={t('admin.trips.down')} aria-label={t('admin.trips.down')}>
          <ToolGlyph tool="down" />
        </button>
      </form>
    {/if}
  </span>
{/snippet}

{#snippet buttons(remove?: string)}
  <div class="form-actions">
    <button type="submit">{t('admin.trips.save')}</button>
    <button type="button" onclick={() => editing = null}>{t('trip.cancel')}</button>
    {#if remove}
      <button type="submit" formaction={remove} class="danger">{t('admin.trips.delete')}</button>
    {/if}
  </div>
{/snippet}

{#snippet stopSelect(selected: string | number | null | undefined, label: string)}
  <label class="grow">
    {label}
    <select name="stopId">
      <option value="" selected={!selected}>{t('admin.trips.noStop')}</option>
      {#each data.stops as stop (stop.id)}
        <option value={stop.id} selected={String(stop.id) === String(selected ?? '')}>{stop.name}</option>
      {/each}
    </select>
  </label>
{/snippet}

<!-- A new leg goes into the stretch it was added from, editing one can move it to another -->
{#snippet legFields(values: { segment?: string | null, stopId?: string | number | null, fromName?: string | null, fromLat?: string | number | null, fromLng?: string | number | null, toName?: string | null, toLat?: string | number | null, toLng?: string | number | null, mode?: string | null, date?: string | null, label?: string | null }, moving: boolean)}
  {#if moving}
    <div class="form-row">
      <label>
        {t('admin.trips.fields.segment')}
        <select name="segment">
          {#each SEGMENT_NAMES as segment (segment)}
            <option value={segment} selected={segment === values.segment}>{t(`admin.trips.segments.${segment}`)}</option>
          {/each}
        </select>
      </label>
      {@render stopSelect(values.stopId, t('admin.trips.fields.legStop'))}
    </div>
  {:else}
    <input type="hidden" name="segment" value={values.segment} />
    <input type="hidden" name="stopId" value={values.stopId ?? ''} />
  {/if}
  <div class="form-row">
    <label class="grow">
      {t('admin.trips.fields.fromName')}
      <input name="fromName" required value={values.fromName ?? ''} />
    </label>
    <Where names={['fromLat', 'fromLng']} values={[values.fromLat, values.fromLng]} required legend={t('admin.trips.legOnMap', {
      name: t('admin.trips.fields.fromName'),
    })} quietLegend />
  </div>
  <div class="form-row">
    <label class="grow">
      {t('admin.trips.fields.toName')}
      <input name="toName" required value={values.toName ?? ''} />
    </label>
    <Where names={['toLat', 'toLng']} values={[values.toLat, values.toLng]} required legend={t('admin.trips.legOnMap', {
      name: t('admin.trips.fields.toName'),
    })} quietLegend />
  </div>
  <ModeChoice value={values.mode} />
  <More label={t('form.legMore')} open={Boolean(values.date || values.label)}>
    <div class="form-row">
      <label>
        {t('admin.trips.fields.legDate')}
        <input name="date" type="date" value={values.date ?? ''} />
      </label>
      <label class="grow">
        {t('admin.trips.fields.legLabel')}
        <input name="label" value={values.label ?? ''} />
      </label>
    </div>
  </More>
{/snippet}

{#snippet noteField(values: { note?: string | null })}
  <More label={t('form.note')} open={Boolean(values.note)}>
    <label>
      {t('admin.trips.fields.note')}
      <textarea name="note" rows="2">{values.note ?? ''}</textarea>
    </label>
  </More>
{/snippet}

{#snippet dayTripFields(values: { title?: string | null, date?: string | null, note?: string | null, mode?: string | null })}
  <div class="form-row">
    <label class="grow">
      {t('admin.trips.fields.title')}
      <input name="title" required value={values.title ?? ''} />
    </label>
    <label>
      {t('admin.trips.fields.dayTripDate')}
      <input name="date" type="date" value={values.date ?? ''} />
    </label>
  </div>
  <ModeChoice value={values.mode} />
  {@render noteField(values)}
{/snippet}

<!-- A pin I'm adding can leave the map to the lookup, so its coordinates fold away with the note. One already placed
     keeps them out where I can change them -->
{#snippet pinFields(values: { name?: string | null, lat?: string | number | null, lng?: string | number | null, note?: string | null }, required: boolean, held: boolean)}
  <label>
    {t('admin.trips.fields.name')}
    <input name="name" required value={values.name ?? ''} />
  </label>
  {#if required}
    <Where values={[values.lat, values.lng]} required />
    {@render noteField(values)}
  {:else}
    <More label={t('form.noteAndMap')} open={Boolean(values.note) || (held && Boolean(values.lat || values.lng))}>
      <label>
        {t('admin.trips.fields.note')}
        <textarea name="note" rows="2">{values.note ?? ''}</textarea>
      </label>
      <Where values={[values.lat, values.lng]} />
      <p class="hint">{t('admin.someday.coordinatesHint')}</p>
    </More>
  {/if}
{/snippet}

{#snippet photoVisibility(selected: string | null | undefined, label: string)}
  <Choice name="visibility" legend={label} options={[
    {
      value: '',
      label: t('admin.trips.photoVisibility.all'),
    },
    ...PHOTO_VISIBILITIES.map(visibility => ({
      value: visibility,
      label: t(`admin.trips.photoVisibility.${visibility}`),
    })),
  ]} value={selected} />
{/snippet}

{#snippet photoFields(values: { caption?: string | null, stopId?: string | number | null, entryId?: string | number | null, visibility?: string | null })}
  <label>
    {t('admin.trips.fields.caption')}
    <input name="caption" value={values.caption ?? ''} />
  </label>
  <div class="form-row">
    {@render stopSelect(values.stopId, t('admin.trips.fields.stop'))}
    <label class="grow">
      {t('admin.trips.fields.photoEntry')}
      <select name="entryId">
        <option value="" selected={!values.entryId}>{t('admin.trips.noEntry')}</option>
        {#each data.entries as entry (entry.id)}
          <option value={entry.id} selected={String(entry.id) === String(values.entryId ?? '')}>{entryLabel(entry)}</option>
        {/each}
      </select>
    </label>
  </div>
  {@render photoVisibility(values.visibility, t('admin.trips.fields.photoVisibility'))}
{/snippet}

<!-- The legs of one stretch of travel, each a line with its form folded away under it -->
{#snippet legList(legs: Leg[])}
  {#if legs.length}
    <ol class="items plain-list">
      {#each legs as leg, index (leg.id)}
        {@const scope = `leg-${leg.id}`}
        <li>
          <div class="item">
            <span class="what">
              {#if leg.mode}
                <ModeGlyph mode={leg.mode} label={t(`look.modes.${leg.mode}`)} />
              {/if}
              {t('admin.trips.legRoute', { from: leg.fromName, to: leg.toName })}{#if leg.label}, {leg.label}{/if}{#if leg.date}, <time datetime={leg.date}>{formatDate(leg.date)}</time>{/if}
            </span>
            {@render tools(scope, '?/moveLeg', leg.id, index, legs.length)}
          </div>
          {@render status(scope)}
          {#if editing === scope}
            <form method="POST" action="?/updateLeg" class="form compact panel" use:enhance={closeOnSave}>
              <input type="hidden" name="id" value={leg.id} />
              {@render legFields(failed(scope) ?? leg, true)}
              {@render buttons('?/deleteLeg')}
            </form>
          {/if}
        </li>
      {/each}
    </ol>
  {/if}
{/snippet}

<!-- A stretch of travel between two points of the trip: how I went, and the legs that draw it -->
{#snippet travel(segment: Leg['segment'], stopId: number | null, mode: Mode | null, label?: string, home?: Place)}
  {@const legs = legsIn(segment, stopId)}
  {@const addScope = `newLeg-${segment}-${stopId ?? ''}`}
  <li class="travel" class:start={segment === 'out'} class:end={segment === 'back'}>
    <span class="marker" aria-hidden="true">
      <span class="rail top"></span>
      {#if mode}
        <ModeGlyph {mode} />
      {/if}
      <span class="rail"></span>
    </span>
    <div class="body">
      <div class="item">
        <p class="what">
          {#if label}
            <strong>{label}</strong>{#if home}, {home.name}<Flag country={home.country} />{/if}
          {/if}
          {#if mode}
            <span class="mode">{t(`look.modes.${mode}`)}</span>
          {/if}
          {#if !legs.length}
            <span class="quiet">{t('admin.trips.straight')}</span>
          {/if}
        </p>
        <span class="tools">
          <button type="button" class="chip" aria-expanded={editing === addScope} onclick={() => toggle(addScope)}>{t('admin.trips.addLeg')}</button>
        </span>
      </div>
      {@render legList(legs)}
      {#if editing === addScope}
        <form method="POST" action="?/addLeg" class="form compact panel" use:enhance={closeOnSave}>
          {@render legFields(failed(addScope) ?? { segment, stopId }, false)}
          {@render status(addScope)}
          {@render buttons()}
        </form>
      {/if}
    </div>
  </li>
{/snippet}

<!-- A day trip out from a stop, with its pins under it -->
{#snippet dayTripList(stopId: number)}
  {@const dayTrips = data.dayTrips[stopId] ?? []}
  {#if dayTrips.length}
    <ol class="day-trips plain-list">
      {#each dayTrips as dayTrip, index (dayTrip.id)}
        {@const scope = `daytrip-${dayTrip.id}`}
        {@const pinScope = `newPin-${dayTrip.id}`}
        <li>
          <div class="item">
            <span class="what">
              {#if dayTrip.mode}
                <ModeGlyph mode={dayTrip.mode} label={t(`look.modes.${dayTrip.mode}`)} />
              {/if}
              <strong>{dayTrip.title}</strong>{#if dayTrip.date}, <time datetime={dayTrip.date}>{formatDate(dayTrip.date)}</time>{/if}
            </span>
            {@render tools(scope, '?/moveDayTrip', dayTrip.id, index, dayTrips.length)}
            <button type="button" class="chip" aria-expanded={editing === pinScope} onclick={() => toggle(pinScope)}>{t('admin.trips.addPin')}</button>
          </div>
          {@render status(scope)}
          {#if editing === scope}
            <form method="POST" action="?/updateDayTrip" class="form compact panel" use:enhance={closeOnSave}>
              <input type="hidden" name="id" value={dayTrip.id} />
              {@render dayTripFields(failed(scope) ?? dayTrip)}
              {@render buttons('?/deleteDayTrip')}
            </form>
          {/if}

          {#if dayTrip.pins.length}
            <ol class="items plain-list">
              {#each dayTrip.pins as pin, pinIndex (pin.id)}
                {@const scope = `pin-${pin.id}`}
                <li>
                  <div class="item">
                    <span class="what"><span class="pin-number small" aria-hidden="true">{pin.label}</span> {pin.name}</span>
                    {@render tools(scope, '?/movePin', pin.id, pinIndex, dayTrip.pins.length)}
                  </div>
                  {@render status(scope)}
                  {#if editing === scope}
                    <form method="POST" action="?/updatePin" class="form compact panel" use:enhance={closeOnSave}>
                      <input type="hidden" name="id" value={pin.id} />
                      {@render pinFields(failed(scope) ?? pin, true, Boolean(failed(scope)))}
                      {@render buttons('?/deletePin')}
                    </form>
                  {/if}
                </li>
              {/each}
            </ol>
          {/if}

          {#if editing === pinScope}
            <form method="POST" action="?/addPin" class="form compact panel" use:enhance={closeOnSave}>
              <input type="hidden" name="dayTripId" value={dayTrip.id} />
              {@render pinFields(failed(pinScope) ?? {}, false, Boolean(failed(pinScope)))}
              {@render status(pinScope)}
              {@render buttons()}
            </form>
          {/if}
        </li>
      {/each}
    </ol>
  {/if}
{/snippet}

{#snippet counts(entries: number, photos: number)}
  <span class="count" class:none={!entries}>{t('admin.trips.entryCount', { count: entries })}</span>
  <span class="count" class:none={!photos}>{t('admin.trips.photoCount', { count: photos })}</span>
{/snippet}

<main class="page">
  {#if data.desk}
    <p class="back"><a href={resolve('/admin/trips')}>{t('admin.trips.back')}</a></p>
  {/if}

  <header class="head">
    <div>
      <div class="title">
        <h1>{data.trip.title}</h1>
        <button type="button" class="glyph-button" aria-expanded={editing === 'trip'} title={t('admin.trips.settings')} aria-label={t('admin.trips.settings')} onclick={() => toggle('trip')}>
          <ToolGlyph tool="cog" />
        </button>
      </div>
      <p class="facts">
        <time datetime={data.trip.startDate}>{formatDateRange(data.trip.startDate, data.trip.endDate)}</time>
        <span>{t('admin.trips.stopCount', { count: data.stops.length })}</span>
        {@render counts(data.entries.length, data.photos.length)}
      </p>
      <p class="facts">
        <VisibilityStamp visibility={data.trip.visibility} />
        <a class="slug" href={tripPage} title={t('admin.trips.openTrip')}>{tripAddress}<ToolGlyph tool="open" /></a>
      </p>
    </div>
    <TripStamp title={data.trip.title} startDate={data.trip.startDate} endDate={data.trip.endDate} shape={look.stamp} color={look.color} mode={isMode(data.trip.mode)
      ? data.trip.mode
      : null} tilt={-3} />
  </header>

  {@render status('trip')}
  {#if editing === 'trip'}
    <div class="settings">
      <form method="POST" action="?/saveTrip" class="form compact" use:enhance={closeOnSave}>
        <label>
          {t('admin.trips.fields.slug')}
          <input name="slug" required value={failed('trip')?.slug ?? data.trip.slug} />
        </label>
        <VisibilityChoice value={failed('trip')?.visibility ?? data.trip.visibility} />
        <fieldset class="look">
          <legend>{t('admin.trips.fields.ink')}</legend>
          <label class="swatch">
            <input type="radio" name="ink" value="" bind:group={ink} />
            <span class="auto">{t('look.auto')}</span>
          </label>
          {#each INK_NAMES as name (name)}
            <label class="swatch" title={t(`look.inks.${name}`)}>
              <input type="radio" name="ink" value={name} bind:group={ink} />
              <span class="dot" style:--ink="var(--trip-{name})"></span>
              <span class="visually-hidden">{t(`look.inks.${name}`)}</span>
            </label>
          {/each}
        </fieldset>
        <fieldset class="look">
          <legend>{t('admin.trips.fields.stamp')}</legend>
          <label class="swatch">
            <input type="radio" name="stamp" value="" bind:group={stamp} />
            <span class="auto">{t('look.auto')}</span>
          </label>
          {#each STAMP_SHAPES as shape (shape)}
            <label class="swatch">
              <input type="radio" name="stamp" value={shape} bind:group={stamp} />
              <span class="auto">{t(`look.stamps.${shape}`)}</span>
            </label>
          {/each}
        </fieldset>
        {@render buttons()}
      </form>
      <form method="POST" action="?/deleteTrip" onsubmit={confirmDelete}>
        <button type="submit" class="danger">{t('admin.trips.deleteTrip')}</button>
      </form>
    </div>
  {/if}

  <section id="members">
    <h2>{t('admin.trips.members.title')}</h2>
    <p class="aside said">{t('admin.trips.members.hint')}</p>

    {#snippet kindChoice(selected: string)}
      <Choice name="kind" legend={t('admin.trips.members.kind')} options={MEMBER_KINDS.map(kind => ({
        value: kind,
        label: t(`admin.trips.members.kinds.${kind}`),
      }))} value={selected} />
    {/snippet}

    {#if data.members.length}
      <ul class="ledger members">
        {#each data.members as member (member.id)}
          {@const scope = `member-${member.id}`}
          {@const who = member.name ?? member.email}
          <li style:--tools={2}>
            <strong>{who}</strong>{#if member.name}, {member.email}{/if}
            <br />{t(`admin.trips.members.kinds.${member.kind}`)}
            {@render status(scope)}

            <form method="POST" action="?/removeMember" class="card-tool" use:enhance>
              <input type="hidden" name="userId" value={member.id} />
              <button type="submit" class="glyph-button danger" onclick={event => confirmRemoveMember(event, who)} title={t('admin.trips.members.remove', { who })} aria-label={t('admin.trips.members.remove', { who })}>
                <ToolGlyph tool="remove" />
              </button>
            </form>
            <details class="card-panel">
              <summary class="glyph-button card-tool" style:--slot={1} title={t('admin.trips.members.change', { who })} aria-label={t('admin.trips.members.change', { who })}>
                <ToolGlyph tool="edit" />
              </summary>
              <form method="POST" action="?/setMember" class="form compact" use:enhance={closeOnSave}>
                <input type="hidden" name="userId" value={member.id} />
                <input type="hidden" name="change" value="on" />
                <div class="form-foot">
                  {@render kindChoice(member.kind)}
                  <div class="form-actions">
                    <button type="submit">{t('admin.trips.save')}</button>
                  </div>
                </div>
              </form>
            </details>
          </li>
        {/each}
      </ul>
    {:else}
      <!-- Only guests can go on a trip. With none at all there's nobody to add yet, and the way to one is an invite -->
      <Empty glyph="people" text={t('admin.trips.members.none')}>
        {#if !data.taggable.length}
          {t('admin.trips.members.inviteFirst')} <a href={resolve('/admin/invites')}>{t('admin.trips.members.toInvites')}</a>
        {/if}
      </Empty>
    {/if}

    {#if data.taggable.length}
      <form method="POST" action="?/setMember" class="form" use:enhance={closeOnSave}>
        <label>
          {t('admin.trips.members.guest')}
          <select name="userId" required>
            {#each data.taggable as guest (guest.id)}
              <option value={guest.id}>{guest.name
                ? `${guest.name}, ${guest.email}`
                : guest.email}</option>
            {/each}
          </select>
        </label>
        <div class="form-foot">
          {@render kindChoice('companion')}
          <div class="form-actions">
            <button type="submit">{t('admin.trips.members.add')}</button>
          </div>
        </div>
      </form>
      {@render status('newMember')}
    {:else if data.members.length}
      <p class="aside said">{t('admin.trips.members.noGuests')}</p>
    {/if}
  </section>

  <section>
    <h2>{t('admin.trips.itinerary')}</h2>

    {#if placed.before.length}
      <p class="aside">{t('trip.beforeStops')}: {t('admin.trips.entryCount', { count: placed.before.length })}</p>
    {/if}

    <!-- The trip in travel order, strung on a line in its ink: the way out, each stop with the way into it, the way back -->
    <ol class="outline plain-list" style:--route={look.color}>
      {@render travel('out', null, data.trip.mode, t('admin.trips.segments.out'), data.home.from)}

      {#each data.stops as stop, index (stop.id)}
        {@const into = legsIn('arrive', stop.id)}
        {@const newDayTrip = `newDayTrip-${stop.id}`}
        <!-- The map draws the way into the first stop as the way out, so it only shows here when it has legs of its own -->
        {#if index > 0 || into.length}
          {@render travel('arrive', stop.id, stop.arrivedBy ?? data.trip.mode)}
        {/if}

        <li class="stop">
          <span class="marker" aria-hidden="true">
            <span class="pin-number" class:base={stop.base || stop.stopover} style:--stamp={look.color}>{numbers.get(stop.id) ?? ''}</span>
            <span class="rail"></span>
          </span>
          <div class="body">
            <div class="item">
              <h3><a href="{tripPage}#stop-{stop.id}">{stop.name}</a>{#if stop.country}, {stop.country}<Flag country={stop.country} />{/if}</h3>
              <span class="tools">
                <button type="button" class="chip" aria-expanded={editing === newDayTrip} onclick={() => toggle(newDayTrip)}>{t('admin.trips.addDayTrip')}</button>
              </span>
            </div>
            <p class="facts">
              {#if stop.arriveOn || stop.departOn}
                <span>{formatDateRange(stop.arriveOn, stop.departOn)}</span>
              {/if}
              {@render counts(placed.byStop.get(stop.id)?.length ?? 0, photosAt.get(stop.id) ?? 0)}
              {#if stop.lat === null || stop.lng === null}
                <span class="warn">{t('admin.trips.offMap')}</span>
              {/if}
            </p>
            {@render dayTripList(stop.id)}
            {#if editing === newDayTrip}
              <form method="POST" action="?/addDayTrip" class="form compact panel" use:enhance={closeOnSave}>
                <input type="hidden" name="stopId" value={stop.id} />
                {@render dayTripFields(failed(newDayTrip) ?? {})}
                {@render status(newDayTrip)}
                {@render buttons()}
              </form>
            {/if}
          </div>
        </li>
      {/each}

      {@render travel('back', null, data.trip.mode, t('admin.trips.segments.back'), data.home.to)}
    </ol>

    {#if !data.stops.length}
      <Empty glyph="pin" text={t('admin.trips.noStops')}>
        <a href={tripPage}>{t('admin.trips.addStopsThere')}</a>
      </Empty>
    {/if}
    {#if placed.loose.length}
      <p class="aside">{t('trip.alongTheWay')}: {t('admin.trips.entryCount', { count: placed.loose.length })}</p>
    {/if}
    {#if photosAt.get(null)}
      <p class="aside">{t('admin.trips.noStop')}: {t('admin.trips.photoCount', { count: photosAt.get(null) ?? 0 })}</p>
    {/if}
  </section>

  <section>
    <div class="item">
      <h2>{t('admin.trips.photos')}</h2>
      <span class="tools">
        <button type="button" class="chip" aria-expanded={editing === 'newPhotos'} onclick={() => toggle('newPhotos')}>{t('admin.trips.addPhotos')}</button>
      </span>
    </div>
    {@render status('newPhotos')}

    <!-- A plain post, so the browser shows how a big upload is getting on -->
    {#if editing === 'newPhotos'}
      <form method="POST" action="?/addPhotos" enctype="multipart/form-data" class="form compact panel">
        <label>
          {t('admin.trips.fields.photos')}
          <input type="file" name="photos" accept="image/jpeg,image/png,image/webp" multiple required />
        </label>
        <p class="hint">{t('admin.trips.photosHint')}</p>
        {@render stopSelect(null, t('admin.trips.fields.photoStop'))}
        {@render photoVisibility(null, t('admin.trips.fields.photosVisibility'))}
        <MetadataChoice value={failed('newPhotos')?.metadata} />
        <div class="form-actions">
          <button type="submit">{t('admin.trips.addPhotos')}</button>
          <button type="button" onclick={() => editing = null}>{t('trip.cancel')}</button>
        </div>
      </form>
    {/if}

    {#if data.photos.length}
      <VisibilityFilter photos={data.photos} bind:value={seenBy} />
      <!-- Each row drags to a new spot, and the arrows still move it one place for the keyboard -->
      <ol class="photos plain-list" {@attach sortable({
        group: 'admin-photos',
        key: 'photos',
        axis: 'column',
        ondrop: ({ id, before }) => act('?/placePhotos', { id, before }),
      })}>
        {#each data.photos as photo, index (photo.id)}
          {#if seenBy === null || (photo.visibility ?? '') === seenBy}
          {@const scope = `photo-${photo.id}`}
          {@const entry = data.entries.find(({ id }) => id === photo.entryId)}
          <li data-drag={photo.id}>
            <img src={photoUrl(photo.id, 'thumb')} alt={photo.caption ?? ''} loading="lazy" width="64" height="64" />
            <div class="body">
              <div class="item">
                <span class="what">
                  {#if photo.caption}
                    {photo.caption}
                  {:else}
                    <span class="quiet">{t('admin.trips.noCaption')}</span>
                  {/if}
                </span>
                {@render tools(scope, '?/movePhoto', photo.id, index, data.photos.length)}
              </div>
              <p class="facts">
                {#if photo.stopName}
                  <span>{photo.stopName}</span>
                {/if}
                {#if entry}
                  <span>{entryLabel(entry)}</span>
                {/if}
                {#if photo.visibility}
                  <span class="warn">{t(`admin.trips.photoVisibility.${photo.visibility}`)}</span>
                {/if}
              </p>
              {@render status(scope)}
              {#if editing === scope}
                <form method="POST" action="?/updatePhoto" class="form compact panel" use:enhance={closeOnSave}>
                  <input type="hidden" name="id" value={photo.id} />
                  {@render photoFields(failed(scope) ?? photo)}
                  <PhotoDetails {photo} typed={failed(scope)} />
                  {@render buttons('?/deletePhoto')}
                </form>
              {/if}
            </div>
          </li>
          {/if}
        {/each}
      </ol>
    {:else}
      <Empty glyph="camera" text={t('admin.trips.noPhotos')} />
    {/if}
  </section>
</main>

<style lang="scss">
  @use 'styles/type';

  .back {
    margin: 0.5rem 0 1.25rem;

    @include type.control;
  }

  // The trip at a glance, with its stamp beside it. The stamp follows the ink and shape pickers before I save
  // The stamp keeps to the right of the facts
  .head {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 1rem 2rem;
    align-items: center;
    margin: 0 0 1rem;

    > :global(.trip-stamp) {
      margin-inline-end: 0.5rem;
    }

    // On a phone the stamp shrinks to sit beside the facts, so it never takes a row of its own
    @media (width < 34rem) {
      gap: 0.75rem;

      > :global(.trip-stamp) {
        zoom: 0.55;
        margin-inline-end: 0;
      }
    }
  }

  // The cog follows the title's last word, however it wraps
  .title {
    margin: 0 0 0.4rem;

    h1 {
      display: inline;
      margin: 0;
    }

    .glyph-button {
      margin-inline-start: 0.5rem;
      vertical-align: 0.35em;
    }
  }

  .facts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem 0.9rem;
    align-items: center;
    margin: 0 0 0.35rem;

    @include type.label;
  }

  // The trip's own address is the way to it
  .slug {
    display: inline-flex;
    gap: 0.3rem;
    align-items: center;
    color: var(--ink-soft);

    &:hover {
      color: var(--ink);
    }
  }

  .count.none {
    opacity: 0.6;
  }

  // Something I probably want to sort out, like a stop the map can't place or a photo not everyone sees
  .warn {
    color: var(--stamp);
  }

  .settings {
    display: grid;
    gap: 0.75rem;
    margin: 0 0 1.5rem;
    padding: 1rem;
    border: 1.5px dashed var(--line);
    border-radius: var(--radius);
    background: var(--paper-light);

    form:last-child {
      justify-self: end;
    }
  }

  section > h2 {
    margin-top: 2rem;
  }

  .aside {
    margin: 0 0 0.75rem;

    @include type.label;
  }

  // An aside that's a sentence and not a count reads as one
  .aside.said {
    @include type.hint;
  }

  // ── The outline ──

  // Two columns: the line the trip is strung on, with a pin for each stop and the way I went between them, then what's there
  .outline {
    margin: 0 0 1.5rem;

    > li {
      display: grid;
      grid-template-columns: 2rem minmax(0, 1fr);
      gap: 0.75rem;
    }
  }

  .marker {
    display: flex;
    flex-direction: column;
    align-items: center;
    color: var(--route);
  }

  // The line between stops, broken where the mode's glyph sits on it
  .rail {
    flex: 1;
    min-height: 0.5rem;
    border-left: 2px dashed color-mix(in srgb, var(--route) 55%, transparent);

    &.top {
      flex: none;
      height: 0.35rem;
      min-height: 0;
    }
  }

  // Home has no pin, so the line starts at the way out and stops at the way back
  .start .rail.top,
  .end .rail:not(.top) {
    visibility: hidden;
  }

  .travel {
    .body {
      padding: 0.35rem 0 0.9rem;
    }

    :global(.mode-glyph) {
      flex: none;
      width: 1.15rem;
      height: 1.15rem;
      margin: 0.2rem 0;
    }
  }

  .stop {
    .marker {
      padding-top: 0.15rem;
    }

    .pin-number {
      margin-bottom: 0.2rem;
    }

    .body {
      padding: 0 0 0.6rem;
    }

    h3 {
      margin: 0;

      @include type.subheading;
    }
  }

  .mode {
    color: var(--sepia);
  }

  .quiet {
    @include type.hint;
  }

  // ── Rows ──

  // One line: what it is, then its quiet buttons pushed to the end. On a narrow screen the buttons drop under it
  .item {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.6rem;
    align-items: baseline;
    justify-content: space-between;

    h2 {
      margin: 2rem 0 0.75rem;
    }
  }

  .what {
    flex: 1 1 14rem;
    min-width: 0;
    margin: 0;

    @include type.body-small;

    :global(.mode-glyph) {
      margin-right: 0.3rem;
      color: var(--route, var(--ink-soft));
    }

    strong {
      font-family: var(--font-type);
      font-weight: 400;
    }

    time {
      color: var(--sepia);
    }
  }

  .tools {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;

    form {
      display: flex;
      gap: 0.3rem;
    }
  }

  .items {
    display: grid;
    gap: 0.3rem;
    margin: 0.3rem 0 0;
  }

  .day-trips {
    display: grid;
    gap: 0.5rem;
    margin: 0.5rem 0 0;

    > li {
      padding-left: 0.75rem;
      border-left: 2px dotted var(--sepia);
    }
  }

  .photos {
    display: grid;
    gap: 0.75rem;

    > li {
      display: grid;
      grid-template-columns: 4rem minmax(0, 1fr);
      gap: 0.75rem;
      align-items: start;
    }

    img {
      display: block;
      width: 4rem;
      height: 4rem;
      object-fit: cover;
      border: 1px solid var(--line);
      background: var(--paper-light);
    }

    .facts {
      margin-top: 0.15rem;
    }
  }

  // ── Forms ──

  // The quiet button on a row, dashed like the ones on the trip page
  .chip {
    padding: 0.15rem 0.5rem;
    border: 1px dashed var(--line);
    border-radius: 4px;
    background: none;
    color: var(--ink-soft);

    @include type.chip;

    white-space: nowrap;

    // Inked like an open glyph button. A pale fill here vanished under the pointer, where the text turns to paper
    &[aria-expanded='true'] {
      border-style: solid;
      border-color: var(--ink);
      background: var(--ink);
      color: var(--paper);
    }
  }

  .look {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    margin: 0;
    padding: 0;
    border: 0;

    legend {
      margin-bottom: 0.25rem;
      padding: 0;

      @include type.label;
      color: var(--ink-soft);
    }
  }

  // The radio itself is hidden and the chip next to it shows the choice, ringed in gold when it's the one
  .swatch {
    display: inline-flex;
    cursor: pointer;

    input {
      position: absolute;
      opacity: 0;
    }

    .auto {
      display: inline-flex;
      align-items: center;
      min-height: calc(var(--control) - 0.25rem);
      padding: 0.2rem 0.75rem;
      border: 1.5px dashed var(--line);
      border-radius: var(--radius);

      @include type.hint;
    }

    .dot {
      width: 1.7rem;
      height: 1.7rem;
      border: 2px solid var(--paper-light);
      border-radius: 50%;
      background: var(--ink);
      box-shadow: 0 0 0 1.5px var(--line);
    }

    // Inked and set down crooked, the same as every other choice of mine
    input:checked + .auto {
      border-style: solid;
      border-color: var(--ink);
      background: var(--ink);
      color: var(--paper-light);
      rotate: -1.5deg;
    }

    input:checked + .dot {
      box-shadow: 0 0 0 2.5px var(--gold);
    }

    input:focus-visible + span {
      outline: 3px solid var(--gold);
      outline-offset: 2px;
    }
  }

  @media (width < 40rem) {
    .outline > li {
      grid-template-columns: 1.5rem minmax(0, 1fr);
      gap: 0.6rem;
    }

    .photos > li {
      grid-template-columns: 3rem minmax(0, 1fr);
    }

    .photos img {
      width: 3rem;
      height: 3rem;
    }
  }
</style>
