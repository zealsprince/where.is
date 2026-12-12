<script lang="ts">
  import type { Mode } from '#lib/look.ts'
  import type { StretchDraft } from '#lib/stretch.svelte.ts'
  import { distanceOf, parseGpx } from '#lib/gpx.ts'
  import { useI18n } from '#lib/i18n/context.ts'
  import { MODES } from '#lib/look.ts'
  import ModeGlyph from './postal/ModeGlyph.svelte'
  import ToolGlyph from './ToolGlyph.svelte'

  interface Props {
    draft: StretchDraft
  }

  const { draft }: Props = $props()
  const i18n = useI18n()
  const { t, formatDate } = i18n

  // Which leg has its label and date open, and which one I'm typing a new place into. By position, since a save
  // hands every leg a new key
  let open = $state<number | null>(null)
  let adding = $state<number | null>(null)

  // Enter takes what's typed, Escape leaves it be
  function typed(event: KeyboardEvent & { currentTarget: HTMLInputElement }, done: (value: string) => void) {
    if (event.key === 'Escape') {
      adding = null
      return
    }
    if (event.key !== 'Enter')
      return

    event.preventDefault()
    const value = event.currentTarget.value.trim()
    if (value)
      done(value)
  }

  const focus = (node: HTMLInputElement) => {
    node.focus()
  }

  // What went wrong with the last file, before it got as far as a save
  let trackError = $state<string | null>(null)

  async function pick(event: Event & { currentTarget: HTMLInputElement }) {
    const input = event.currentTarget
    const [file] = input.files ?? []
    input.value = ''
    if (!file)
      return

    const problem = draft.lay(parseGpx(await file.text()))
    trackError = problem && t(problem, { count: 20 })
  }

  // How long a leg's line runs, and how far I climbed when a track I recorded says
  function stats(leg: StretchDraft['legs'][number]) {
    if (!leg.path)
      return null

    const distance = (distanceOf(leg.path.map(([lng, lat]) => ({ lat, lng }))) / 1000)
      .toLocaleString(i18n.locale, { maximumFractionDigits: 1 })
    return leg.ascent === null
      ? t('trip.distance', { distance })
      : t('trip.distanceClimb', {
          distance,
          ascent: Math.round(leg.ascent).toLocaleString(i18n.locale),
        })
  }
</script>

<div class="ladder" aria-busy={draft.saving}>
  <div class="all" role="group" aria-label={t('trip.allBy')}>
    <span>{t('trip.allBy')}</span>
    {#each MODES as mode (mode)}
      <button type="button" class="glyph-button" aria-pressed={draft.allBy === mode} title={t(`look.modes.${mode}`)} aria-label={t(`look.modes.${mode}`)} disabled={draft.saving} onclick={() => draft.everyLeg(mode)}>
        <ModeGlyph {mode} />
      </button>
    {/each}
  </div>

  <div class="track">
    <label class:disabled={draft.saving}>
      <input type="file" accept=".gpx,application/gpx+xml" disabled={draft.saving} onchange={pick} />
      {t('trip.layTrack')}
    </label>
    <p class="hint">{t('trip.trackHint')}</p>
  </div>
  {#if trackError}
    <p class="error" role="alert">{trackError}</p>
  {/if}

  {#if !draft.stored}
    <div class="unstored">
      <p class="hint">{t('trip.notStored')}</p>
      <button type="button" disabled={draft.saving || !draft.complete} onclick={() => draft.route()}>{t('trip.routeIt')}</button>
    </div>
  {/if}

  <ol class="rungs plain-list">
    {#each draft.rungs as place, index (place.key)}
      <li class="place" class:fixed={place.fixed}>
        {#if place.fixed}
          <span class="name">{place.name}</span>
        {:else}
          <input
            value={place.name}
            placeholder={t('trip.place')}
            aria-label={t('trip.place')}
            disabled={draft.saving}
            onkeydown={event => typed(event, name => draft.rename(index, name))}
            onchange={event => draft.rename(index, event.currentTarget.value)}
          />
          {#if draft.rungs.length > 2}
            <button type="button" class="glyph-button" title={t('trip.takeOut', { name: place.name })} aria-label={t('trip.takeOut', { name: place.name })} disabled={draft.saving} onclick={() => draft.remove(index)}>
              <ToolGlyph tool="remove" />
            </button>
          {/if}
        {/if}
      </li>

      {#if index < draft.legs.length}
        {@const leg = draft.legs[index]}
        <li class="gap">
          <label class="mode">
            <ModeGlyph mode={leg.mode} />
            <select aria-label={t('trip.legMode')} value={leg.mode} disabled={draft.saving} onchange={event => draft.mode(index, event.currentTarget.value as Mode)}>
              {#each MODES as mode (mode)}
                <option value={mode}>{t(`look.modes.${mode}`)}</option>
              {/each}
            </select>
          </label>
          {#if leg.label || leg.date}
            <span class="detail">{[leg.label, leg.date && formatDate(leg.date)].filter(Boolean).join(', ')}</span>
          {/if}
          {#if stats(leg)}
            <span class="detail">{stats(leg)}</span>
          {/if}

          <span class="tools">
            <button type="button" class="glyph-button" aria-expanded={open === index} title={t('trip.legDetails')} aria-label={t('trip.legDetails')} onclick={() => open = open === index
              ? null
              : index}>
              <ToolGlyph tool="edit" />
            </button>
            {#if leg.recorded}
              <button type="button" class="glyph-button" title={t('trip.forgetTrack')} aria-label={t('trip.forgetTrack')} disabled={draft.saving} onclick={() => draft.forget(index)}>
                <ToolGlyph tool="straight" />
              </button>
            {/if}
            {#if leg.via.length}
              <button type="button" class="glyph-button" title={t('trip.straighten')} aria-label={t('trip.straighten')} disabled={draft.saving} onclick={() => draft.bend(index, [])}>
                <ToolGlyph tool="straight" />
              </button>
            {/if}
            <button type="button" class="glyph-button" aria-expanded={adding === index} title={t('trip.addPlace')} aria-label={t('trip.addPlace')} onclick={() => adding = adding === index
              ? null
              : index}>
              <ToolGlyph tool="add" />
            </button>
          </span>

          {#if adding === index}
            <input
              class="new-place"
              placeholder={t('trip.place')}
              aria-label={t('trip.addPlace')}
              disabled={draft.saving}
              {@attach focus}
              onkeydown={event => typed(event, (name) => {
                adding = null
                draft.insert(index, { name })
              })}
            />
          {/if}

          {#if open === index}
            <div class="details">
              <label class="grow">
                {t('admin.trips.fields.legLabel')}
                <input value={leg.label} disabled={draft.saving} onchange={event => draft.details(index, event.currentTarget.value.trim(), leg.date)} />
              </label>
              <label>
                {t('admin.trips.fields.legDate')}
                <input type="date" value={leg.date} disabled={draft.saving} onchange={event => draft.details(index, leg.label, event.currentTarget.value)} />
              </label>
            </div>
          {/if}
        </li>
      {/if}
    {/each}
  </ol>

  <p class="hint">{t('trip.ladderHint')}</p>
  {#if draft.error}
    <p class="error" role="alert">{draft.error}</p>
  {/if}
</div>

<style lang="scss">
  .ladder {
    display: grid;
    gap: 0.75rem;
    margin: 0.75rem 0 0;
    font-size: 0.95rem;
    // Below the map, which stays pinned at the top while I edit
    scroll-margin-top: calc(var(--header-height, 3.8rem) + clamp(20rem, 60svh, 44rem) + 4.5rem);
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

  .track {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 0.75rem;
    align-items: center;

    .hint {
      flex: 1 1 16rem;
      margin: 0;
    }

    // The file picker itself is hidden behind its label, which looks like every other button here
    input {
      position: absolute;
      width: 1px;
      height: 1px;
      opacity: 0;
    }

    // Dressed as the buttons are in app.scss, at the size of the route button below
    label {
      position: relative;
      padding: 0.3rem 0.8rem;
      border: 1.5px solid var(--ink);
      border-radius: var(--radius);
      font-family: var(--font-type);
      font-size: 0.85rem;
      letter-spacing: 0.04em;
      cursor: pointer;

      &:hover:not(.disabled) {
        background: var(--ink);
        color: var(--paper);
      }

      &:has(:focus-visible) {
        outline: 3px solid var(--gold);
        outline-offset: 2px;
        box-shadow: 0 0 0 2px var(--ink);
      }

      &.disabled {
        opacity: 0.45;
        cursor: default;
      }
    }
  }

  .unstored {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 0.75rem;
    align-items: center;

    button {
      padding: 0.3rem 0.8rem;
      font-size: 0.85rem;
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
      min-height: 0;
      padding: 0.1rem 1.3rem 0.1rem 0.3rem;
      background-position: calc(100% - 0.65rem) 52%, calc(100% - 0.35rem) 52%;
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
    .gap:has([aria-expanded='true']) .tools {
      opacity: 1;
    }
  }

  .new-place {
    flex-basis: 100%;
    max-width: 22rem;
    padding: 0.3rem 0.5rem;
    font-size: 0.95rem;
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
</style>
