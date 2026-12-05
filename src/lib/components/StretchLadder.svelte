<script lang="ts" module>
  export interface LadderEnd {
    name: string
    lat: number | null
    lng: number | null
  }

  export interface LadderStretch {
    key: string
    segment: 'out' | 'arrive' | 'back'
    stopId: number | null
    // The stop at either end, fixed in place. The way out starts and the way home ends wherever I say
    start: LadderEnd | null
    end: LadderEnd | null
    mode: string | null
  }

  export interface LadderLegRow {
    id: number
    fromName: string
    fromLat: number
    fromLng: number
    toName: string
    toLat: number
    toLng: number
    mode: string | null
    label: string | null
    date: string | null
  }
</script>

<script lang="ts">
  import type { SubmitFunction } from '$app/forms'
  import type { Mode } from '#lib/look.ts'
  import { enhance } from '$app/forms'
  import { useI18n } from '#lib/i18n/context.ts'
  import { MODES } from '#lib/look.ts'
  import ModeGlyph from './postal/ModeGlyph.svelte'
  import ToolGlyph from './ToolGlyph.svelte'

  interface Props {
    stretch: LadderStretch
    chain: readonly LadderLegRow[]
    // The leg out on the map for dragging, if any
    onMap: number | null
    onshow: (id: number) => void
    onclose: () => void
  }

  const { stretch, chain, onMap, onshow, onclose }: Props = $props()
  const { t, formatDate } = useI18n()

  interface Rung extends LadderEnd {
    key: number
  }

  interface Gap {
    key: number
    id: number | null
    mode: Mode
    label: string
    date: string
    open: boolean
  }

  const isMode = (value: string | null | undefined): value is Mode => MODES.includes(value as Mode)

  let next = 0
  let rungs = $state<Rung[]>([])
  let gaps = $state<Gap[]>([])
  let dirty = $state(false)
  let saving = $state(false)
  let error = $state<string | null>(null)
  // A place I just added, to put the cursor in
  let fresh = $state<number | null>(null)

  const firstFixed = $derived(stretch.segment !== 'out')
  const lastFixed = $derived(stretch.segment !== 'back')
  const fallback = $derived<Mode>(isMode(stretch.mode)
    ? stretch.mode
    : 'train')

  const blank = (): Rung => ({
    key: next++,
    name: '',
    lat: null,
    lng: null,
  })
  const rung = (end: LadderEnd): Rung => ({
    key: next++,
    name: end.name,
    lat: end.lat,
    lng: end.lng,
  })
  const gap = (mode: Mode, from?: Partial<Gap>): Gap => ({
    key: next++,
    id: null,
    mode,
    label: '',
    date: '',
    open: false,
    ...from,
  })

  // The ladder as the stretch's legs have it, the stops at the ends as the itinerary has them now
  function reset() {
    const ends = chain.length
      ? [
          { name: chain[0].fromName, lat: chain[0].fromLat, lng: chain[0].fromLng },
          ...chain.map(leg => ({ name: leg.toName, lat: leg.toLat, lng: leg.toLng })),
        ]
      : [stretch.start, stretch.end]

    if (firstFixed && stretch.start)
      ends[0] = stretch.start
    if (lastFixed && stretch.end)
      ends[ends.length - 1] = stretch.end

    rungs = ends.map(end => end
      ? rung(end)
      : blank())
    gaps = chain.length
      ? chain.map(leg => gap(isMode(leg.mode)
          ? leg.mode
          : fallback, { id: leg.id, label: leg.label ?? '', date: leg.date ?? '' }))
      : [
          gap(fallback),
        ]
    error = null
  }

  // Fresh from the page whenever it loads new legs, a drag on the map or a save, unless I'm partway through changes
  $effect.pre(() => {
    void [chain, stretch.start, stretch.end]
    if (!dirty)
      reset()
  })

  function changed() {
    dirty = true
    error = null
  }

  // A new place splits the leg it goes into, both halves going the way the whole one did
  function insert(index: number) {
    const place = blank()
    const split = gaps[index]
    rungs.splice(index + 1, 0, place)
    gaps.splice(index, 1, gap(split.mode, { label: split.label, date: split.date }), gap(split.mode))
    fresh = place.key
    changed()
  }

  // Taking a place out joins the legs either side of it into one. An open end just loses its leg
  function remove(index: number) {
    rungs.splice(index, 1)
    if (index === 0)
      gaps.splice(0, 1)
    else if (index === gaps.length)
      gaps.splice(-1, 1)
    else
      gaps.splice(index - 1, 2, gap(gaps[index - 1].mode, { label: gaps[index - 1].label, date: gaps[index - 1].date }))
    changed()
  }

  // A renamed place is somewhere new, so it's looked up again when I save
  function rename(index: number, name: string) {
    rungs[index].name = name
    rungs[index].lat = null
    rungs[index].lng = null
    changed()
  }

  function allBy(mode: Mode) {
    for (const each of gaps)
      each.mode = mode
    changed()
  }

  const shared = $derived(gaps.every(each => each.mode === gaps[0]?.mode)
    ? gaps[0]?.mode
    : null)

  // Only a leg that's saved as the ladder shows it can go out on the map
  function saved(index: number) {
    const leg = chain.find(each => each.id === gaps[index].id)
    const [from, to] = [rungs[index], rungs[index + 1]]
    return leg !== undefined
      && leg.mode === gaps[index].mode
      && leg.fromLat === from.lat && leg.fromLng === from.lng
      && leg.toLat === to.lat && leg.toLng === to.lng
  }

  const fixed = (index: number) => (index === 0 && firstFixed) || (index === rungs.length - 1 && lastFixed)

  const ladder = $derived(JSON.stringify({
    places: rungs.map(({ name, lat, lng }) => ({ name, lat, lng })),
    legs: gaps.map(({ id, mode, label, date }) => ({ id, mode, label, date })),
  }))

  const submit: SubmitFunction = () => {
    saving = true
    error = null

    return async ({ result, update }) => {
      saving = false
      if (result.type === 'failure') {
        error = String(result.data?.error ?? '')
        return
      }

      if (result.type === 'success')
        dirty = false
      await update({ reset: false })
    }
  }
</script>

<form class="ladder" method="POST" action="?/setStretch" use:enhance={submit}>
  <input type="hidden" name="stretch" value={stretch.key} />
  <input type="hidden" name="segment" value={stretch.segment} />
  <input type="hidden" name="stopId" value={stretch.stopId ?? ''} />
  <input type="hidden" name="ladder" value={ladder} />

  <div class="all" role="group" aria-label={t('trip.allBy')}>
    <span>{t('trip.allBy')}</span>
    {#each MODES as mode (mode)}
      <button type="button" class="glyph-button" aria-pressed={shared === mode} title={t(`look.modes.${mode}`)} aria-label={t(`look.modes.${mode}`)} onclick={() => allBy(mode)}>
        <ModeGlyph {mode} />
      </button>
    {/each}
  </div>

  <ol class="rungs plain-list">
    {#each rungs as place, index (place.key)}
      <li class="place" class:fixed={fixed(index)}>
        {#if fixed(index)}
          <span class="name">{place.name}</span>
        {:else}
          <input
            value={place.name}
            placeholder={t('trip.place')}
            aria-label={t('trip.place')}
            required
            oninput={event => rename(index, event.currentTarget.value)}
            {@attach (node) => {
              if (place.key === fresh) {
                node.focus()
                fresh = null
              }
            }}
          />
          {#if rungs.length > 2}
            <button type="button" class="glyph-button" title={t('trip.takeOut', { name: place.name })} aria-label={t('trip.takeOut', { name: place.name })} onclick={() => remove(index)}>
              <ToolGlyph tool="remove" />
            </button>
          {/if}
        {/if}
      </li>

      {#if index < gaps.length}
        {@const leg = gaps[index]}
        <li class="gap">
          <label class="mode">
            <ModeGlyph mode={leg.mode} />
            <select aria-label={t('trip.legMode')} value={leg.mode} onchange={(event) => {
              leg.mode = event.currentTarget.value as Mode
              changed()
            }}>
              {#each MODES as mode (mode)}
                <option value={mode}>{t(`look.modes.${mode}`)}</option>
              {/each}
            </select>
          </label>
          {#if leg.label || leg.date}
            <span class="detail">{[leg.label, leg.date && formatDate(leg.date)].filter(Boolean).join(', ')}</span>
          {/if}

          <span class="tools">
            <button type="button" class="glyph-button" aria-expanded={leg.open} title={t('trip.legDetails')} aria-label={t('trip.legDetails')} onclick={() => leg.open = !leg.open}>
              <ToolGlyph tool="edit" />
            </button>
            {#if leg.id !== null && saved(index)}
              {@const id = leg.id}
              <button type="button" class="glyph-button" aria-pressed={onMap === id} title={t('trip.onMap')} aria-label={t('trip.onMap')} onclick={() => onshow(id)}>
                <ToolGlyph tool="map" />
              </button>
            {/if}
            <button type="button" class="glyph-button" title={t('trip.addPlace')} aria-label={t('trip.addPlace')} onclick={() => insert(index)}>
              <ToolGlyph tool="add" />
            </button>
          </span>

          {#if leg.open}
            <div class="details">
              <label class="grow">
                {t('admin.trips.fields.legLabel')}
                <input value={leg.label} oninput={(event) => {
                  leg.label = event.currentTarget.value
                  changed()
                }} />
              </label>
              <label>
                {t('admin.trips.fields.legDate')}
                <input type="date" value={leg.date} oninput={(event) => {
                  leg.date = event.currentTarget.value
                  changed()
                }} />
              </label>
            </div>
          {/if}
        </li>
      {/if}
    {/each}
  </ol>

  <p class="hint">{t('trip.ladderHint')}</p>
  {#if error}
    <p class="error" role="alert">{error}</p>
  {/if}

  <div class="actions">
    <button type="submit" disabled={!dirty || saving}>
      {saving
        ? t('trip.lookingUp')
        : t('trip.saveWay')}
    </button>
    <button type="button" onclick={onclose}>{t('trip.close')}</button>
  </div>
</form>

<style lang="scss">
  .ladder {
    display: grid;
    gap: 0.75rem;
    margin: 0.75rem 0 0;
    font-size: 0.95rem;
  }

  .all {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    align-items: center;

    span {
      margin-inline-end: 0.25rem;
      color: var(--ink-soft);
      font-family: var(--font-type);
      font-size: 0.75rem;
    }

    :global(.mode-glyph) {
      width: 1rem;
      height: 1rem;
    }
  }

  // The route drawn down the left: a dot for every place, a dashed line through the legs between them
  .rungs {
    --rail: 0.45rem;

    display: grid;
  }

  .place,
  .gap {
    position: relative;
    padding-left: 1.6rem;
  }

  .place {
    display: flex;
    gap: 0.4rem;
    align-items: center;
    min-height: 2.25rem;

    &::before {
      content: '';
      position: absolute;
      top: 50%;
      left: calc(var(--rail) - 0.35rem);
      width: 0.7rem;
      height: 0.7rem;
      border: 2px solid var(--ink);
      border-radius: 50%;
      background: var(--paper);
      translate: 0 -50%;
    }

    &.fixed::before {
      background: var(--ink);
    }

    input {
      max-width: 22rem;
      padding: 0.3rem 0.5rem;
      font-size: 0.95rem;
    }
  }

  .name {
    font-family: var(--font-type);
  }

  .gap {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.6rem;
    align-items: center;
    padding-block: 0.35rem;

    &::before {
      content: '';
      position: absolute;
      top: -0.5rem;
      bottom: -0.5rem;
      left: calc(var(--rail) - 1px);
      border-left: 2px dashed var(--line);
    }
  }

  .mode {
    display: inline-flex;
    gap: 0.3rem;
    align-items: center;
    color: var(--ink-soft);

    :global(.mode-glyph) {
      width: 1rem;
      height: 1rem;
    }

    select {
      width: auto;
      padding: 0.1rem 0.3rem;
      border-style: dashed;
      border-width: 1px;
      font-family: var(--font-type);
      font-size: 0.75rem;
    }
  }

  .detail {
    color: var(--ink-soft);
    font-size: 0.85rem;
  }

  .tools {
    display: inline-flex;
    gap: 0.3rem;
  }

  // Where there's a pointer, a leg's tools wait until I'm on it
  @media (hover: hover) and (min-width: 48rem) {
    .gap .tools {
      opacity: 0;
      transition: opacity 120ms ease-out;
    }

    .gap:hover .tools,
    .gap:focus-within .tools,
    .gap:has([aria-expanded='true'], [aria-pressed='true']) .tools {
      opacity: 1;
    }
  }

  .details {
    display: flex;
    flex-basis: 100%;
    flex-wrap: wrap;
    gap: 0.5rem;

    label {
      display: grid;
      gap: 0.2rem;
      font-family: var(--font-type);
      font-size: 0.75rem;
    }

    .grow {
      flex: 1 1 12rem;
    }

    input {
      padding: 0.3rem 0.5rem;
      font-size: 0.95rem;
    }
  }

  .hint,
  .error {
    margin: 0;
    font-size: 0.85rem;
  }

  .hint {
    color: var(--ink-soft);
  }

  .error {
    color: var(--error);
  }

  .actions {
    display: flex;
    gap: 0.5rem;
  }
</style>
