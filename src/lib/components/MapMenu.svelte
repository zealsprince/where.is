<script lang="ts">
  import { deserialize } from '$app/forms'
  import { goto, invalidateAll } from '$app/navigation'
  import { resolve } from '$app/paths'
  import { useI18n } from '#lib/i18n/context.ts'

  interface Props {
    // Where I right-clicked, on the map and on the screen
    at: { lat: number, lng: number, x: number, y: number }
    underway?: { id: number, title: string }
    onclose: () => void
  }

  const { at, underway, onclose }: Props = $props()
  const { t } = useI18n()

  // Opened near an edge it moves in just far enough to be seen whole
  const EDGE = 8
  let width = $state(0)
  let height = $state(0)
  let screenWidth = $state(0)
  let screenHeight = $state(0)
  const left = $derived(Math.max(EDGE, Math.min(at.x, screenWidth - width - EDGE)))
  const top = $derived(Math.max(EDGE, Math.min(at.y, screenHeight - height - EDGE)))

  let note = $state<string | null>(null)
  let busy = $state(false)

  // A form action, posted the way its own form would post it, and what it said back
  async function act(action: string, values: Record<string, string>) {
    const body = new FormData()
    for (const [name, value] of Object.entries(values))
      body.set(name, value)

    const response = await fetch(action, {
      method: 'POST',
      body,
      headers: { 'x-sveltekit-action': 'true' },
    })
    return deserialize(await response.text())
  }

  // Each names its place off the map on the server. A new trip opens in admin to be filled in, the other two stay here
  async function choose(kind: 'startTrip' | 'addStop' | 'someday') {
    const spot = {
      lat: at.lat.toFixed(4),
      lng: at.lng.toFixed(4),
    }

    busy = true
    const result = kind === 'someday'
      ? await act(`${resolve('/admin/someday')}?/create`, { ...spot, name: '', visibility: 'public' })
      : await act(`?/${kind}`, {
          ...spot,
          tripId: String(underway?.id ?? ''),
        })
    busy = false

    if (result.type === 'success' && kind === 'startTrip') {
      onclose()
      await goto(resolve('/admin/trips/[id]', {
        id: String(result.data?.tripId),
      }))
    }
    else if (result.type === 'success') {
      note = kind === 'addStop'
        ? t('home.menu.stopAdded', {
            place: String(result.data?.stop ?? ''),
            trip: String(result.data?.trip ?? ''),
          })
        : t('home.menu.added')
      await invalidateAll()
    }
    else {
      note = result.type === 'failure'
        ? String(result.data?.error ?? t('home.menu.failed'))
        : t('home.menu.failed')
    }
  }
</script>

<svelte:window
  bind:innerWidth={screenWidth}
  bind:innerHeight={screenHeight}
  onkeydown={(event) => {
    if (event.key === 'Escape')
      onclose()
  }}
  onpointerdown={(event) => {
    if (!(event.target instanceof Element && event.target.closest('.map-menu')))
      onclose()
  }}
/>

<!-- A small card where I right-clicked, with what I can do at that spot -->
<div class="map-menu" role="menu" aria-label={t('home.menu.label')} style:left="{left}px" style:top="{top}px" bind:offsetWidth={width} bind:offsetHeight={height}>
  <p class="coordinates">{at.lat.toFixed(4)}, {at.lng.toFixed(4)}</p>
  <button type="button" role="menuitem" disabled={busy} onclick={() => choose('startTrip')}>{t('home.menu.startTrip')}</button>
  {#if underway}
    <button type="button" role="menuitem" disabled={busy} onclick={() => choose('addStop')}>{t('home.menu.addStop', { trip: underway.title })}</button>
  {/if}
  <button type="button" role="menuitem" disabled={busy} onclick={() => choose('someday')}>{t('home.menu.someday')}</button>
  {#if note}
    <p class="note" role="status">{note}</p>
  {/if}
</div>

<style lang="scss">
  @use 'styles/type';

  .map-menu {
    position: fixed;
    z-index: 30;
    display: grid;
    gap: 0.35rem;
    min-width: 11rem;
    max-width: calc(100vw - 1rem);
    padding: 0.6rem;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--paper-light);
    box-shadow: 0 6px 18px rgb(0 0 0 / 18%);

    button {
      text-align: start;
    }

    .coordinates,
    .note {
      margin: 0;

      @include type.label;
      color: var(--ink-soft);
    }
  }
</style>
