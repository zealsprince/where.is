<script lang="ts">
  import type { Map as MapLibreMap } from 'maplibre-gl'
  import type { DayTripRoute, Marker, Pin, SomedayPin } from '#lib/map/bounds.ts'
  import type { ThreadOverlay } from '#lib/map/overlay.ts'
  import type { PinKind } from '#lib/map/pins.ts'
  import type { ScreenPoint } from '#lib/map/rope.ts'
  import type { Rect } from '#lib/map/sketch.ts'
  import type { ThreadPalette } from '#lib/map/threads.ts'
  import { PUBLIC_PROTOMAPS_KEY } from '$app/env/public'
  import { mount, unmount } from 'svelte'
  import PushPin from '#lib/components/PushPin.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { boundsFor, groupByTrip } from '#lib/map/bounds.ts'
  import { threadOverlay } from '#lib/map/overlay.ts'
  import { tiltFor } from '#lib/map/pins.ts'
  import { headRect, placeLabels, sketchProjection } from '#lib/map/sketch.ts'
  import { buildThreads } from '#lib/map/threads.ts'

  interface Props {
    stops: Pin[]
    markers?: Marker[]
    dayTrips?: DayTripRoute[]
    someday?: SomedayPin[]
    interactive?: boolean
    letPageScroll?: boolean
    reserveBottom?: number
    class?: string
    labelLocale?: string
  }

  interface MapPin {
    key: string
    kind: PinKind
    text: string
    title: string
    label: string
    lat: number
    lng: number
    tilt: number
  }

  const { stops, markers = [], dayTrips = [], someday = [], interactive = true, letPageScroll = false, reserveBottom = 0, class: className = '', labelLocale }: Props = $props()
  const i18n = useI18n()
  const { t } = i18n
  const NOW = '★'

  // Someday pins first, then day trips, check-ins last, so the bigger pins sit on top where they crowd
  const pins = $derived([
    ...someday.map(place => ({
      key: `someday-${place.id}`,
      kind: 'someday' as const,
      text: '',
      title: `${t('someday.heading')}: ${place.name}`,
      label: place.name,
      lat: place.lat,
      lng: place.lng,
    })),
    ...dayTrips.flatMap((dayTrip, index) => dayTrip.pins.map(pin => ({
      key: `day-${index}-${pin.label}`,
      kind: 'minor' as const,
      text: pin.label,
      title: `${t('map.dayTrip')}: ${pin.name ?? pin.label}`,
      label: pin.name ?? '',
      lat: pin.lat,
      lng: pin.lng,
    }))),
    ...groupByTrip(stops).flat().map(stop => ({
      key: `stop-${stop.id}`,
      kind: 'main' as const,
      text: String(stop.position),
      title: stop.name,
      label: stop.name,
      lat: stop.lat,
      lng: stop.lng,
    })),
    ...markers.map((marker, index) => ({
      key: `now-${index}`,
      kind: 'now' as const,
      text: NOW,
      title: `${t('map.now')}: ${marker.label}`,
      label: marker.label,
      lat: marker.lat,
      lng: marker.lng,
    })),
  ].map((pin, index): MapPin => ({
    ...pin,
    tilt: tiltFor(index),
  })))
  const threads = $derived(buildThreads(stops, dayTrips))
  const live = $derived(Boolean(PUBLIC_PROTOMAPS_KEY) && pins.length > 0)

  function threadPalette(element: Element): ThreadPalette {
    const styles = getComputedStyle(element)
    return {
      route: styles.getPropertyValue('--stamp').trim() || '#b5402f',
      shadow: styles.getPropertyValue('--ink').trim() || '#1f3a5f',
      daytrip: styles.getPropertyValue('--sepia').trim() || '#6b4f3a',
    }
  }

  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

  let container = $state<HTMLDivElement>()
  let refit: ((bottom: number) => void) | undefined

  // More room on top, where the pin heads stand above their points
  function fitPadding(bottom: number) {
    return {
      top: 64,
      right: 48,
      bottom: 32 + bottom,
      left: 48,
    }
  }

  // Runs only in the browser, so the server never loads MapLibre
  $effect(() => {
    const key = PUBLIC_PROTOMAPS_KEY
    const element = container
    if (!key || !element || !pins.length)
      return

    const lang = labelLocale ?? i18n.locale
    const locale = {
      'CooperativeGesturesHandler.WindowsHelpText': t('map.gestureWindows'),
      'CooperativeGesturesHandler.MacHelpText': t('map.gestureMac'),
      'CooperativeGesturesHandler.MobileHelpText': t('map.gestureMobile'),
    }
    const points = pins
    const strings = threads
    let map: MapLibreMap | undefined
    let overlay: ThreadOverlay | undefined
    const mounted: ReturnType<typeof mount>[] = []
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
      const instance = new maplibre.Map({
        container: element,
        style: parchmentStyle(key, lang, paletteFrom(element)),
        interactive,
        // The page keeps the wheel and one finger drags. The map wants Ctrl or Cmd with the wheel, or two fingers
        cooperativeGestures: letPageScroll,
        locale,
        attributionControl: { compact: true },
        ...(single
          ? {
              center: [points[0].lng, points[0].lat],
              zoom: 9,
            }
          : {
              bounds,
              fitBoundsOptions: {
                padding: fitPadding(reserveBottom),
                maxZoom: 11,
              },
            }),
      })
      map = instance
      if (!single) {
        refit = bottom => instance.fitBounds(bounds, {
          padding: fitPadding(bottom),
          maxZoom: 11,
          animate: false,
        })
      }
      if (interactive)
        instance.addControl(new maplibre.NavigationControl({ showCompass: false }), 'top-right')

      // The threads go in before the markers, so every pin stands on top of them
      const threadLayer = threadOverlay({
        target: element,
        insert: canvas => instance.getCanvasContainer().append(canvas),
        threads: strings,
        project: ({ lat, lng }) => instance.project([lng, lat]),
        palette: threadPalette(element),
        reducedMotion: reducedMotion(),
      })
      overlay = threadLayer
      instance.on('movestart', () => threadLayer.moving(true))
      instance.on('move', () => threadLayer.move())
      instance.on('moveend', () => threadLayer.moving(false))

      for (const pin of points) {
        const marker = document.createElement('div')
        marker.className = 'trip-marker'
        marker.title = pin.title
        marker.setAttribute('aria-hidden', 'true')
        mounted.push(mount(PushPin, {
          target: marker,
          props: { kind: pin.kind, text: pin.text, tilt: pin.tilt },
        }))
        // The marker is a zero-size box, so its top left corner is the needle tip
        new maplibre.Marker({ element: marker, anchor: 'top-left', subpixelPositioning: true })
          .setLngLat([pin.lng, pin.lat])
          .addTo(instance)
      }
    })()

    return () => {
      cancelled = true
      refit = undefined
      overlay?.destroy()
      map?.remove()
      for (const component of mounted)
        void unmount(component)
    }
  })

  // The reserve is often measured after the map has fitted itself, so fit again with it
  $effect(() => {
    const bottom = reserveBottom
    refit?.(bottom)
  })

  // The sketch for when there are no tiles: the same pins and threads on a plain projection
  const PADDING = {
    top: 56,
    right: 44,
    bottom: 36,
    left: 44,
  }
  // Server-rendered pins are placed on a box of the usual shape, then moved once the real size is known
  const FALLBACK = { width: 1000, height: 625 }

  let sketch = $state<HTMLDivElement>()
  let width = $state(0)
  let height = $state(0)
  const labelWidths = $state<number[]>([])
  const labelHeights = $state<number[]>([])

  const measured = $derived(width > 0 && height > 0)
  const box = $derived(measured
    ? { width, height }
    : FALLBACK)
  const padding = $derived({ ...PADDING, bottom: PADDING.bottom + reserveBottom })
  const project = $derived(sketchProjection(pins, box.width, box.height, padding))
  const anchors = $derived(pins.map(pin => project(pin)))
  const heads = $derived(pins.map((pin, index) => headRect(pin.kind, anchors[index], pin.tilt)))

  const RANKS: Record<PinKind, number> = {
    main: 0,
    now: 1,
    minor: 2,
    someday: 3,
  }

  const labels = $derived.by(() => {
    const placed: (Rect | undefined)[] = pins.map(() => undefined)
    // Main stops pick their spots first, then check-ins, day trip pins and someday places
    const order = pins
      .map((pin, index) => ({ pin, index }))
      .filter(({ pin }) => pin.label)
      .toSorted((a, b) => RANKS[a.pin.kind] - RANKS[b.pin.kind])
    const compass = {
      x: box.width - 56,
      y: box.height - 52,
      width: 44,
      height: 44,
    }
    const rects = placeLabels(order.map(({ pin, index }) => ({
      anchor: anchors[index],
      head: heads[index],
      width: labelWidths[index] || pin.label.length * 10 + 12,
      height: labelHeights[index] || 26,
    })), box, [...heads, compass])
    order.forEach(({ index }, at) => placed[index] = rects[at])
    return placed
  })

  // Pixels once measured, otherwise a share of the fallback box plus a pixel offset from the point
  function at(anchor: ScreenPoint, dx = 0, dy = 0) {
    if (measured)
      return { left: `${anchor.x + dx}px`, top: `${anchor.y + dy}px` }
    return {
      left: `calc(${anchor.x / FALLBACK.width * 100}% + ${dx}px)`,
      top: `calc(${anchor.y / FALLBACK.height * 100}% + ${dy}px)`,
    }
  }

  $effect(() => {
    const element = sketch
    const strings = threads
    if (live || !element || !strings.length)
      return
    const points = pins
    const inset = padding
    let cached = { width: -1, height: -1, project }
    const overlay = threadOverlay({
      target: element,
      insert: canvas => element.prepend(canvas),
      threads: strings,
      // Rounded like the clientWidth and clientHeight the pins are laid out with
      project: (point, boxWidth, boxHeight) => {
        const roundWidth = Math.round(boxWidth)
        const roundHeight = Math.round(boxHeight)
        if (cached.width !== roundWidth || cached.height !== roundHeight) {
          cached = {
            width: roundWidth,
            height: roundHeight,
            project: sketchProjection(points, roundWidth, roundHeight, inset),
          }
        }
        return cached.project(point)
      },
      palette: threadPalette(element),
      reducedMotion: reducedMotion(),
    })
    return () => overlay.destroy()
  })
</script>

<div class="map {className}" class:sketch={!live} role="region" aria-label={t('map.label')}>
  {#if live}
    <div class="canvas" bind:this={container}></div>
  {:else}
    <div class="paper" bind:this={sketch} bind:clientWidth={width} bind:clientHeight={height}>
      <!-- The itinerary below the map carries the same stops for assistive tech -->
      <ul class="board" aria-hidden="true">
        {#each pins as pin, index (pin.key)}
          {@const spot = at(anchors[index])}
          {@const label = labels[index]}
          <li>
            <span class="spot" style:left={spot.left} style:top={spot.top} title={pin.title}>
              <PushPin kind={pin.kind} text={pin.text} tilt={pin.tilt} />
            </span>
            {#if pin.label}
              {@const place = label
                ? at(anchors[index], label.x - anchors[index].x, label.y - anchors[index].y)
                : spot}
              <span
                class="label"
                class:minor={pin.kind === 'minor' || pin.kind === 'someday'}
                style:left={place.left}
                style:top={place.top}
                bind:offsetWidth={labelWidths[index]}
                bind:offsetHeight={labelHeights[index]}
              >{pin.label}</span>
            {/if}
          </li>
        {/each}
      </ul>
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

  .canvas,
  .paper {
    position: absolute;
    inset: 0;
  }

  // A hand-drawn chart for when there are no tiles: a faint graticule under the pins
  .sketch {
    background-color: var(--map-land);
    background-image:
      linear-gradient(rgb(61 83 119 / 9%) 1px, transparent 1px),
      linear-gradient(90deg, rgb(61 83 119 / 9%) 1px, transparent 1px),
      linear-gradient(rgb(61 83 119 / 4%) 1px, transparent 1px),
      linear-gradient(90deg, rgb(61 83 119 / 4%) 1px, transparent 1px),
      radial-gradient(ellipse at 85% 110%, rgb(185 196 201 / 55%), transparent 55%);
    background-size: 6rem 6rem, 6rem 6rem, 1.5rem 1.5rem, 1.5rem 1.5rem, 100% 100%;
  }

  .board {
    position: absolute;
    inset: 0;
    margin: 0;
    padding: 0;
    list-style: none;
    isolation: isolate;
  }

  .spot,
  .label {
    position: absolute;
  }

  .spot {
    z-index: 1;
  }

  .label {
    z-index: 2;
    padding: 0.1rem 0.35rem;
    background: rgb(243 234 216 / 82%);
    font-family: var(--font-type);
    font-size: 1rem;
    line-height: 1.3;
    white-space: nowrap;

    &.minor {
      color: var(--sepia);
      font-size: 0.85rem;
    }
  }

  @media (width < 40rem) {
    .label {
      font-size: 0.85rem;

      &.minor {
        font-size: 0.75rem;
      }
    }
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
</style>
