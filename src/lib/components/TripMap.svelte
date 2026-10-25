<script lang="ts">
  import type { Map as MapLibreMap } from 'maplibre-gl'
  import type { DayTripRoute, Marker, Pin } from '#lib/map/bounds.ts'
  import { PUBLIC_PROTOMAPS_KEY } from '$app/env/public'
  import { useI18n } from '#lib/i18n/context.ts'
  import { boundsFor, dayTripPath, groupByTrip } from '#lib/map/bounds.ts'

  interface Props {
    stops: Pin[]
    markers?: Marker[]
    dayTrips?: DayTripRoute[]
    interactive?: boolean
    class?: string
    labelLocale?: string
  }

  const { stops, markers = [], dayTrips = [], interactive = true, class: className = '', labelLocale }: Props = $props()
  const i18n = useI18n()
  const { t } = i18n

  const groups = $derived(groupByTrip(stops))
  const dayTripPins = $derived(dayTrips.flatMap(dayTrip => dayTrip.pins))
  const live = $derived(Boolean(PUBLIC_PROTOMAPS_KEY) && (stops.length > 0 || markers.length > 0 || dayTripPins.length > 0))
  // The sketch hangs day trips under their base, and any whose base isn't on the map go at the end
  const excursions = $derived(Map.groupBy(dayTrips.filter(dayTrip => dayTrip.pins.length), dayTrip => dayTrip.stopId))
  const stranded = $derived([...excursions].filter(([stopId]) => !stops.some(stop => stop.id === stopId)).flatMap(([, list]) => list))
  const NOW = '★'

  let container = $state<HTMLDivElement>()

  // Runs only in the browser, so the server never loads MapLibre
  $effect(() => {
    const key = PUBLIC_PROTOMAPS_KEY
    const element = container
    if (!key || !element || (!groups.length && !markers.length && !dayTripPins.length))
      return

    const lang = labelLocale ?? i18n.locale
    const points = [
      ...groups.flat(),
      ...dayTripPins,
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

      for (const dayTrip of dayTrips) {
        for (const point of dayTrip.pins) {
          const pin = document.createElement('div')
          pin.className = 'trip-pin minor'
          pin.title = `${t('map.dayTrip')}: ${point.name ?? point.label}`
          pin.setAttribute('aria-hidden', 'true')
          pin.textContent = point.label
          // The smaller point reaches about 4px below the box
          new maplibre.Marker({
            element: pin,
            anchor: 'bottom',
            offset: [0, -4],
          }).setLngLat([point.lng, point.lat]).addTo(map)
        }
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

      const styles = getComputedStyle(element)
      const ink = styles.getPropertyValue('--ink-soft').trim() || '#3d5377'
      const sepia = styles.getPropertyValue('--sepia').trim() || '#6b4f3a'
      const bases = new Map(groups.flat().map(stop => [stop.id, stop]))
      map.on('load', () => {
        map?.addSource('day-trips', {
          type: 'geojson',
          data: {
            type: 'FeatureCollection',
            features: dayTrips
              .map(dayTrip => dayTripPath(bases.get(dayTrip.stopId), dayTrip.pins))
              .filter(path => path.length)
              .map(coordinates => ({
                type: 'Feature',
                properties: {},
                geometry: { type: 'LineString', coordinates },
              })),
          },
        })
        map?.addLayer({
          id: 'day-trips',
          type: 'line',
          source: 'day-trips',
          paint: {
            'line-color': sepia,
            'line-opacity': 0.7,
            'line-width': 1,
            'line-dasharray': [3, 2],
          },
        })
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

{#snippet excursion(dayTrip: DayTripRoute)}
  <ol class="excursion">
    {#each dayTrip.pins as pin (pin.label)}
      <li>
        <span class="trip-pin minor">{pin.label}</span>
        <span class="name">{pin.name ?? ''}</span>
      </li>
    {/each}
  </ol>
{/snippet}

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
              <span class="stop">
                <span class="trip-pin">{stop.position}</span>
                <span class="name">{stop.name}</span>
              </span>
              {#each excursions.get(stop.id) ?? [] as dayTrip, index (index)}
                {@render excursion(dayTrip)}
              {/each}
            </li>
          {/each}
        </ol>
      {/each}
      {#if stranded.length}
        <div class="route">
          {#each stranded as dayTrip, index (index)}
            {@render excursion(dayTrip)}
          {/each}
        </div>
      {/if}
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

    > li {
      position: relative;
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

  .stop,
  .loose li {
    display: flex;
    gap: 0.75rem;
    align-items: center;
  }

  // Check-ins aren't a route, so no legs between them
  .loose li:not(:last-child)::after {
    content: none;
  }

  // A day trip hangs off its base on a fainter dotted spur, one spur per pin
  .excursion {
    position: relative;
    margin: 0.35rem 0 0 2.6rem;
    padding: 0;
    list-style: none;

    &::before {
      content: '';
      position: absolute;
      top: -0.35rem;
      bottom: 0.65rem;
      left: -1.25rem;
      border-left: 2px dotted var(--sepia);
      opacity: 0.7;
    }

    li {
      position: relative;
      display: flex;
      gap: 0.5rem;
      align-items: center;
      padding-top: 0.35rem;

      &::before {
        content: '';
        position: absolute;
        top: calc(0.35rem + 0.65rem - 1px);
        left: -1.25rem;
        width: 1rem;
        border-top: 2px dotted var(--sepia);
        opacity: 0.7;
      }
    }

    .name {
      font-size: 0.95rem;
    }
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

  .map :global(.trip-pin.minor) {
    width: 1.4rem;
    height: 1.4rem;
    font-size: 0.66rem;
  }

  .map :global(.trip-pin.minor)::before {
    border-width: 1.5px;
  }

  .map :global(.trip-pin.now) {
    color: var(--ink);
  }

  .map :global(.trip-pin.now)::before {
    background: var(--gold);
  }
</style>
