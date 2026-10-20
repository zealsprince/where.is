<script lang="ts">
  import type { Map as MapLibreMap } from 'maplibre-gl'
  import type { Marker, Pin } from '#lib/map/bounds.ts'
  import { PUBLIC_PROTOMAPS_KEY } from '$app/env/public'
  import { useI18n } from '#lib/i18n/context.ts'
  import { boundsFor, groupByTrip } from '#lib/map/bounds.ts'

  interface Props {
    stops: Pin[]
    markers?: Marker[]
    interactive?: boolean
    class?: string
    labelLocale?: string
  }

  const { stops, markers = [], interactive = true, class: className = '', labelLocale }: Props = $props()
  const i18n = useI18n()
  const { t } = i18n

  const groups = $derived(groupByTrip(stops))
  const live = $derived(Boolean(PUBLIC_PROTOMAPS_KEY) && (stops.length > 0 || markers.length > 0))
  const NOW = '★'

  let container = $state<HTMLDivElement>()

  // Runs only in the browser, so the server never loads MapLibre
  $effect(() => {
    const key = PUBLIC_PROTOMAPS_KEY
    const element = container
    if (!key || !element || (!groups.length && !markers.length))
      return

    const lang = labelLocale ?? i18n.locale
    const points = [
      ...groups.flat(),
      ...markers,
    ]
    let map: MapLibreMap | undefined
    let cancelled = false

    void (async () => {
      const [maplibre, worker, { paletteFrom, parchmentStyle }] = await Promise.all([
        import('maplibre-gl'),
        import('maplibre-gl/dist/maplibre-gl-worker.mjs?url'),
        import('#lib/map/style.ts'),
        import('maplibre-gl/dist/maplibre-gl.css'),
      ])
      if (cancelled)
        return

      maplibre.setWorkerUrl(worker.default)
      const bounds = boundsFor(points)!
      const single = points.length === 1
      map = new maplibre.Map({
        container: element,
        style: parchmentStyle(key, lang, paletteFrom(element)),
        interactive,
        attributionControl: { compact: true },
        ...(single
          ? {
              center: [points[0].lng, points[0].lat],
              zoom: 9,
            }
          : {
              bounds,
              fitBoundsOptions: { padding: 48, maxZoom: 11 },
            }),
      })
      if (interactive)
        map.addControl(new maplibre.NavigationControl({ showCompass: false }), 'top-right')

      for (const stop of groups.flat()) {
        const pin = document.createElement('div')
        pin.className = 'trip-pin'
        pin.title = stop.name
        pin.setAttribute('aria-hidden', 'true')
        pin.textContent = String(stop.position)
        // The turned point reaches about 6px below the box
        new maplibre.Marker({
          element: pin,
          anchor: 'bottom',
          offset: [0, -6],
        }).setLngLat([stop.lng, stop.lat]).addTo(map)
      }

      for (const marker of markers) {
        const pin = document.createElement('div')
        pin.className = 'trip-pin now'
        pin.title = `${t('map.now')}: ${marker.label}`
        pin.setAttribute('aria-hidden', 'true')
        pin.textContent = NOW
        new maplibre.Marker({
          element: pin,
          anchor: 'bottom',
          offset: [0, -6],
        }).setLngLat([marker.lng, marker.lat]).addTo(map)
      }

      const ink = getComputedStyle(element).getPropertyValue('--ink-soft').trim() || '#3d5377'
      map.on('load', () => {
        map?.addSource('routes', {
          type: 'geojson',
          data: {
            type: 'FeatureCollection',
            features: groups.filter(group => group.length > 1).map(group => ({
              type: 'Feature',
              properties: {},
              geometry: {
                type: 'LineString',
                coordinates: group.map(stop => [stop.lng, stop.lat]),
              },
            })),
          },
        })
        map?.addLayer({
          id: 'routes',
          type: 'line',
          source: 'routes',
          paint: {
            'line-color': ink,
            'line-width': 2,
            'line-dasharray': [2, 2],
          },
        })
      })
    })()

    return () => {
      cancelled = true
      map?.remove()
    }
  })
</script>

<div class="map {className}" class:sketch={!live} role="region" aria-label={t('map.label')}>
  {#if live}
    <div class="canvas" bind:this={container}></div>
  {:else}
    <!-- The itinerary below the map carries the same stops for assistive tech -->
    <div class="routes" aria-hidden="true">
      {#each groups as group, index (group[0]?.tripId ?? index)}
        <ol class="route">
          {#each group as stop (stop.id)}
            <li>
              <span class="trip-pin">{stop.position}</span>
              <span class="name">{stop.name}</span>
            </li>
          {/each}
        </ol>
      {/each}
      {#if markers.length}
        <ul class="route loose">
          {#each markers as marker, index (index)}
            <li>
              <span class="trip-pin now">{NOW}</span>
              <span class="name">{marker.label}</span>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
    <span class="compass" aria-hidden="true">{t('map.north')}</span>
  {/if}
</div>

<style lang="scss">
  .map {
    position: relative;
    width: 100%;
    min-height: 16rem;
    aspect-ratio: 16 / 10;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: 2px;
    background: var(--map-land);
    box-shadow: var(--shadow);
  }

  .canvas {
    position: absolute;
    inset: 0;
  }

  // A hand-drawn chart for when there are no tiles: faint graticule and a pencilled route
  .sketch {
    overflow: auto;
    background-color: var(--map-land);
    background-image:
      linear-gradient(rgb(61 83 119 / 9%) 1px, transparent 1px),
      linear-gradient(90deg, rgb(61 83 119 / 9%) 1px, transparent 1px),
      linear-gradient(rgb(61 83 119 / 4%) 1px, transparent 1px),
      linear-gradient(90deg, rgb(61 83 119 / 4%) 1px, transparent 1px),
      radial-gradient(ellipse at 85% 110%, rgb(185 196 201 / 55%), transparent 55%);
    background-size: 6rem 6rem, 6rem 6rem, 1.5rem 1.5rem, 1.5rem 1.5rem, 100% 100%;
  }

  .routes {
    display: flex;
    flex-wrap: wrap;
    gap: 1.5rem 4rem;
    align-content: center;
    justify-content: center;
    min-height: 100%;
    padding: 2rem;
  }

  .route {
    margin: 0;
    padding: 0;
    list-style: none;

    li {
      position: relative;
      display: flex;
      gap: 0.75rem;
      align-items: center;
      padding-bottom: 1.6rem;

      // Dotted leg to the next stop, drawn from the centre of this pin
      &:not(:last-child)::after {
        content: '';
        position: absolute;
        top: 1.9rem;
        bottom: 0.1rem;
        left: calc(0.875rem - 1px);
        border-left: 2px dotted var(--ink-soft);
      }

      &:last-child {
        padding-bottom: 0;
      }
    }
  }

  // Check-ins aren't a route, so no legs between them
  .loose li:not(:last-child)::after {
    content: none;
  }

  .name {
    padding: 0 0.35rem;
    background: rgb(243 234 216 / 80%);
    font-family: var(--font-type);
    font-size: 1.1rem;
  }

  .compass {
    position: absolute;
    right: 1rem;
    bottom: 0.75rem;
    display: grid;
    place-items: center;
    width: 2.25rem;
    height: 2.25rem;
    border: 1.5px solid var(--sepia);
    border-radius: 50%;
    color: var(--sepia);
    font-family: var(--font-type);
    font-size: 0.9rem;

    &::before {
      content: '';
      position: absolute;
      top: -0.55rem;
      border: 0.3rem solid transparent;
      border-bottom: 0.45rem solid var(--sepia);
    }
  }

  // Teardrop turned so its point lands on the spot, with the number upright on top
  .map :global(.trip-pin) {
    position: relative;
    display: grid;
    flex: none;
    place-items: center;
    width: 1.75rem;
    height: 1.75rem;
    isolation: isolate;
    color: var(--paper-light);
    font-family: var(--font-type);
    font-size: 0.85rem;
    line-height: 1;
  }

  .map :global(.trip-pin)::before {
    content: '';
    position: absolute;
    inset: 0;
    z-index: -1;
    border: 2px solid var(--ink);
    border-radius: 50% 50% 50% 0;
    background: var(--stamp);
    rotate: -45deg;
  }

  .map :global(.trip-pin.now) {
    color: var(--ink);
  }

  .map :global(.trip-pin.now)::before {
    background: var(--gold);
  }
</style>
