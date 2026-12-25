<script lang="ts">
  import type { Marker as MapLibreMarker, MapMouseEvent, MapTouchEvent } from 'maplibre-gl'
  import type { Attachment } from 'svelte/attachments'
  import type { DayTripRoute, Marker, Pin, SomedayPin } from '#lib/map/bounds.ts'
  import type { Cluster, Place } from '#lib/map/clusters.ts'
  import type { Strengths } from '#lib/map/emphasis.ts'
  import type { KeptMap } from '#lib/map/keep.ts'
  import type { ThreadOverlay } from '#lib/map/overlay.ts'
  import type { PinKind, PinTarget } from '#lib/map/pins.ts'
  import type { ScreenPoint } from '#lib/map/rope.ts'
  import type { Rect } from '#lib/map/sketch.ts'
  import type { Thread, TripHome, TripLeg } from '#lib/map/threads.ts'
  import type { TraceStep } from '#lib/map/trace.ts'
  import type { LngLat, StretchChange, StretchShape } from '#lib/stretch.svelte.ts'
  import { PUBLIC_PROTOMAPS_KEY } from '$app/env/public'
  import { mount, unmount, untrack } from 'svelte'
  import { backStep } from '#lib/backstep.ts'
  import Compass from '#lib/components/postal/Compass.svelte'
  import PushPin from '#lib/components/PushPin.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { boundsFor, groupByTrip, stopNumbers } from '#lib/map/bounds.ts'
  import { clusterPlaces, dotSize, spread } from '#lib/map/clusters.ts'
  import { FADED, SMALL_BELOW, strengthOf, tripStrengths } from '#lib/map/emphasis.ts'
  import { keepMap, takeMap } from '#lib/map/keep.ts'
  import { bendIndex, GRAB, nearestSegment } from '#lib/map/legedit.ts'
  import { threadOverlay } from '#lib/map/overlay.ts'
  import { threadPalette } from '#lib/map/palette.ts'
  import { tiltFor } from '#lib/map/pins.ts'
  import { headRect, placeLabels, sketchProjection } from '#lib/map/sketch.ts'
  import { buildThreads, dayTripTurns, overGround } from '#lib/map/threads.ts'
  import { tracePlan } from '#lib/map/trace.ts'
  import { watchTheme } from '#lib/theme.ts'

  interface Props {
    stops: Pin[]
    markers?: Marker[]
    dayTrips?: DayTripRoute[]
    /** Where each trip left from and came back to, for the dashed legs. Left out, there are none */
    homes?: TripHome[]
    /** The one trip whose dashed legs show. Null shows none */
    homeFor?: number | null
    /** How I actually travelled, where a straight line won't do. Out and back legs only ever come to signed-in readers */
    legs?: TripLeg[]
    someday?: SomedayPin[]
    /** Plain dots for places, grouped by whose they are. Close dots of one group merge into one with a count */
    places?: Place[]
    interactive?: boolean
    /** One finger scrolls the page past the map and two move it. For a map that scrolls away with the page */
    letPageScroll?: boolean
    /** On a phone, a button in the corner opens the map over the whole screen */
    expandable?: boolean
    reserveBottom?: number
    /** Room a panel takes from the left edge, kept clear when the map frames its pins */
    reserveLeft?: number
    /** The trip the map looks at: its pins are framed and the others fade. Null shows them all */
    focus?: number | null
    /** How strongly each trip shows when nothing is in focus, from 0 to 1. A trip left out shows in full */
    emphasis?: Strengths
    /** A point to go and look at. Hand over a new object each time, the same point twice in a row included */
    spot?: { lat: number, lng: number } | null
    /** Makes the pins clickable. They stay out of the tab order, so whatever lists the same places has to offer the same choice */
    onselect?: (target: PinTarget) => void
    /** The stop a picked trip is passing as it plays out on the map, and null once it's done */
    ontrace?: (stop: number | null) => void
    class?: string
    labelLocale?: string
    /** One stretch of travel to edit on the map: its places and the legs between them, each point [lng, lat]. Mine alone */
    editing?: StretchShape | null
    /** What I did to the stretch on the map */
    onstretch?: (change: StretchChange) => void
    /** A right click on the map: where it landed on the earth, and where on the screen to open a menu. Mine alone */
    onpoint?: (at: { lat: number, lng: number, x: number, y: number }) => void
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
    target: PinTarget
    color?: string
  }

  const { stops, markers = [], dayTrips = [], homes = [], homeFor = null, legs = [], someday = [], places = [], interactive = true, letPageScroll = false, expandable = false, reserveBottom = 0, reserveLeft = 0, focus = null, emphasis, spot = null, onselect, class: className = '', labelLocale, editing = null, onstretch, ontrace, onpoint }: Props = $props()
  const i18n = useI18n()
  const { t } = i18n

  // A day trip pin belongs to the trip of the stop it sets out from, and wears its ink
  const bases = $derived(new Map(stops.map(stop => [stop.id, stop])))

  // Someday pins first, then day trips, the home pin last, so the bigger pins sit on top where they crowd
  const pins = $derived([
    ...someday.map(place => ({
      key: `someday-${place.id}`,
      kind: 'someday' as const,
      text: '',
      title: `${t('someday.heading')}: ${place.name}`,
      label: place.name,
      lat: place.lat,
      lng: place.lng,
      target: { kind: 'someday' as const, id: place.id },
    })),
    ...dayTrips.flatMap((dayTrip, index) => dayTrip.pins.map(pin => ({
      key: `day-${index}-${pin.label}`,
      kind: 'minor' as const,
      text: pin.label,
      title: `${t('map.dayTrip')}: ${pin.name ?? pin.label}`,
      label: pin.name ?? '',
      lat: pin.lat,
      lng: pin.lng,
      target: {
        kind: 'minor' as const,
        id: dayTrip.stopId,
        tripId: bases.get(dayTrip.stopId)?.tripId,
      },
      color: bases.get(dayTrip.stopId)?.color,
    }))),
    ...groupByTrip(stops).flatMap((group) => {
      const numbers = stopNumbers(group)
      return group.map(stop => ({
        stop,
        number: stop.number === undefined
          ? numbers.get(stop.id)
          : stop.number,
      }))
    }).map(({ stop, number }) => ({
      key: `stop-${stop.id}`,
      // A base is a smaller pin with nothing on its head
      kind: number
        ? 'main' as const
        : 'minor' as const,
      text: number
        ? String(number)
        : '',
      title: stop.name,
      label: stop.name,
      lat: stop.lat,
      lng: stop.lng,
      target: { kind: 'main' as const, id: stop.id, tripId: stop.tripId },
      color: stop.color,
    })),
    ...markers.map((marker, index) => ({
      key: `now-${index}`,
      kind: 'now' as const,
      text: marker.glyph,
      title: `${marker.title}: ${marker.label}`,
      label: marker.label,
      lat: marker.lat,
      lng: marker.lng,
      target: { kind: 'now' as const },
    })),
  ].map((pin, index): MapPin => ({
    ...pin,
    tilt: tiltFor(index),
  })))
  const threads = $derived(buildThreads(stops, dayTrips, homes, legs))
  // The pins the live map is built around, as text. A reload that brings the same places back hands over new objects,
  // and comparing what they say keeps that from setting the map up again. New threads alone are swapped in on the map
  // as it stands, so a leg dragged and routed again doesn't throw the view back to the whole trip
  const drawn = $derived(JSON.stringify(pins))
  const threaded = $derived(JSON.stringify(threads))
  const dotted = $derived(JSON.stringify(places))
  const live = $derived(Boolean(PUBLIC_PROTOMAPS_KEY) && (pins.length > 0 || places.length > 0))

  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

  let container = $state<HTMLDivElement>()

  // ── Over the whole screen, on a phone ──

  let expanded = $state(false)
  const step = backStep(() => expanded = false)
  $effect(() => step.drop)

  function expand() {
    expanded = true
    step.enter()
  }

  function collapse() {
    expanded = false
    return step.leave()
  }

  // What a pin leads to is on the page under the map
  async function select(target: PinTarget) {
    if (expanded)
      await collapse()
    onselect?.(target)
  }

  // What the live map hands back once it's built, for the effect that follows the focus and the reserves
  interface Stage {
    frame: (trip: number | null, bottom: number, left: number, animate: boolean) => void
    highlight: (strengths: Strengths) => void
    goTo: (point: { lat: number, lng: number }, bottom: number, left: number) => void
    rethread: (next: Thread[], key: string) => void
    trace: (trip: number | null, steps?: readonly TraceStep[], onstep?: (step: number | null) => void) => void
    edit: (stretch: StretchShape) => () => void
    yieldScroll: (yielding: boolean) => void
  }
  let stage = $state.raw<Stage>()
  // The sketch's string, for the same reason
  let sketchLayer = $state.raw<ThreadOverlay>()

  // More room on top, where the pin heads stand above their points
  function fitPadding(bottom: number, left: number) {
    return {
      top: 64,
      right: 48,
      bottom: 32 + bottom,
      left: 48 + left,
    }
  }

  // Where a single point goes: the middle of what the reserves leave free. An offset and not padding, because
  // padding handed to easeTo stays on the map and every fit after it would add its own on top
  function centreOffset(bottom: number, left: number): [number, number] {
    const { top, right, bottom: below, left: beside } = fitPadding(bottom, left)
    return [(beside - right) / 2, (top - below) / 2]
  }

  // A trip in focus outranks whatever the page asked for. The rest keep what the page gave them, faded at most, so a
  // trip the page filtered or capped off stays off
  const strengths = $derived.by((): Strengths => {
    if (focus === null)
      return emphasis ?? new Map<number, number>()

    if (!emphasis) {
      return tripStrengths({
        order: groupByTrip(stops).map(group => group[0].tripId!),
        focus,
      })
    }

    return new Map([...emphasis].map(([id, strength]) => [
      id,
      id === focus
        ? 1
        : Math.min(strength, FADED),
    ]))
  })

  // The gold pin keeps its colour whatever is in focus, it's home and not part of any one trip's line
  const pinStrength = (pin: MapPin, of: Strengths) => pin.kind === 'now'
    ? 1
    : strengthOf(of, pin.target.tripId)

  // Faint trips step back and their pins shrink to a dot at the needle, so only the trips I'm looking at carry numbers
  // The opacity goes on the pin inside the marker: MapLibre writes the marker's own opacity on every move
  function dim(element: HTMLElement, strength: number) {
    const pin = element.querySelector<HTMLElement>('.push-pin') ?? element
    pin.style.opacity = strength < 1
      ? String(Math.max(strength, 0.3))
      : ''
    element.classList.toggle('faded', strength < 1)
    element.classList.toggle('small', strength < SMALL_BELOW)
    element.classList.toggle('hidden', strength === 0)
  }

  const inFocus = (trip: number | null) => trip === null
    ? pins
    : pins.filter(pin => pin.target.tripId === trip)

  // Everything in view: the pins, the roads and stations the legs run through, and home at either end of the one trip
  // whose way out and back is shown. A picked trip shows its own. With none picked, only a trip page has one. Home only
  // counts when I went there over the ground: a flight to Europe would leave the trip itself a speck mid-ocean
  const coverOf = (trip: number | null) => {
    const homeTrip = trip ?? homeFor
    const home = homes.find(each => each.tripId === homeTrip)
    const homeLeg = (leg: TripLeg) => leg.tripId === homeTrip && overGround(leg.mode ?? home?.mode)
    return [
      ...inFocus(trip),
      ...trip === null
        ? places
        : [],
      ...legs
        .filter(leg => (trip === null || leg.tripId === trip) && (leg.segment === 'arrive' || leg.segment === 'day' || homeLeg(leg)))
        .flatMap(leg => [
          leg.from,
          leg.to,
          ...leg.path ?? [],
        ]),
      ...home && overGround(home.mode)
        ? [home.from, home.to].filter(point => point !== null)
        : [],
    ]
  }

  // A dot as it's drawn: its size, whose colour, and a count once it stands for more than one place
  function dotLook(cluster: Cluster<Place>) {
    const first = cluster.members[0]
    return {
      size: dotSize(cluster.count),
      color: first.color,
      square: Boolean(first.square),
      planned: Boolean(first.planned),
      text: cluster.count > 1
        ? String(cluster.count)
        : '',
      title: cluster.count > 1
        ? t(first.planned
            ? 'map.plannedPlaces'
            : 'map.places', { name: first.who, count: cluster.count })
        : first.title,
    }
  }

  function dotElement(cluster: Cluster<Place>) {
    const look = dotLook(cluster)
    const element = document.createElement('div')
    element.className = 'place-dot'
    element.classList.toggle('square', look.square)
    element.classList.toggle('planned', look.planned)
    element.style.setProperty('--dot', look.color)
    element.style.setProperty('--size', `${look.size}px`)
    element.title = look.title
    element.textContent = look.text
    element.setAttribute('aria-hidden', 'true')
    return element
  }

  // Runs only in the browser, so the server never loads MapLibre
  $effect(() => {
    const key = PUBLIC_PROTOMAPS_KEY
    const element = container
    void drawn
    void dotted
    const points = untrack(() => pins)
    const spots = untrack(() => places)
    const strings = untrack(() => threads)
    if (!key || !element || (!points.length && !spots.length))
      return

    const lang = labelLocale ?? i18n.locale
    const locale = {
      'CooperativeGesturesHandler.WindowsHelpText': t('map.gestureWindows'),
      'CooperativeGesturesHandler.MacHelpText': t('map.gestureMac'),
      'CooperativeGesturesHandler.MobileHelpText': t('map.gestureMobile'),
    }
    let held: KeptMap | undefined
    let overlay: ThreadOverlay | undefined
    let unwatch: (() => void) | undefined
    let unhook: (() => void) | undefined
    let undot: (() => void) | undefined
    const mounted: ReturnType<typeof mount>[] = []
    const placed: MapLibreMarker[] = []
    const dots: MapLibreMarker[] = []
    let folding = 0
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
      const cover = untrack(() => coverOf(null))
      const bounds = boundsFor(cover)!
      const single = cover.length === 1
      const padding = untrack(() => fitPadding(reserveBottom, reserveLeft))
      const first = paletteFrom(element)

      // The map another page left behind comes with its tiles, so it only has to be shown this page's corner of the world
      held = takeMap({ key, lang, interactive })
      if (held) {
        element.append(held.host)
        held.map.resize()

        // The theme may have changed while it was put away
        if (held.dark !== first.dark) {
          held.map.setStyle(parchmentStyle(key, lang, first, held.icons))
          held.dark = first.dark
        }

        if (single) {
          held.map.jumpTo({
            center: [cover[0].lng, cover[0].lat],
            zoom: 9,
          })
        }
        else {
          held.map.fitBounds(bounds, { padding, maxZoom: 11, animate: false })
        }
      }
      else {
        // MapLibre gets an element of its own inside the page's, one that can leave with it
        const host = document.createElement('div')
        host.style.cssText = 'position: absolute; inset: 0;'
        element.append(host)

        const fresh = new maplibre.Map({
          container: host,
          style: parchmentStyle(key, lang, first),
          interactive,
          locale,
          attributionControl: { compact: true },
          ...(single
            ? {
                center: [cover[0].lng, cover[0].lat],
                zoom: 9,
              }
            : {
                bounds,
                fitBoundsOptions: {
                  padding,
                  maxZoom: 11,
                },
              }),
        })
        if (interactive)
          fresh.addControl(new maplibre.NavigationControl({ showCompass: false }), 'top-right')

        held = {
          key,
          lang,
          interactive,
          map: fresh,
          host,
          icons: first.dark
            ? 'dark'
            : 'light',
          dark: first.dark,
        }
      }

      const kept = held
      const instance = kept.map

      // On a small map the open credits cover a good part of it. They fold to their button after a moment, the way
      // MapLibre folds them on the first drag
      if (untrack(() => expandable) && matchMedia('(width < 48rem)').matches) {
        folding = window.setTimeout(() => {
          element.querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show')
        }, 5000)
      }

      // The threads go right over the tiles and under the markers, so every pin stands on top of them
      const lay = (next: Thread[]) => threadOverlay({
        target: element,
        insert: canvas => instance.getCanvas().after(canvas),
        threads: next,
        project: ({ lat, lng }) => instance.project([lng, lat]),
        palette: threadPalette(element),
        strengths: untrack(() => strengths),
        reducedMotion: reducedMotion(),
      })
      overlay = lay(strings)
      let laid = untrack(() => threaded)
      let shownStretch: string | undefined
      // A trace waiting on the map to finish moving to its trip
      let landing: (() => void) | undefined

      const started = () => overlay?.moving(true)
      const moved = () => overlay?.move()
      const ended = () => overlay?.moving(false)
      instance.on('movestart', started)
      instance.on('move', moved)
      instance.on('moveend', ended)

      // The browser's own menu only gives way when the page has a menu of its own to show
      const pointed = ({ lngLat, originalEvent }: MapMouseEvent) => {
        if (!onpoint)
          return

        originalEvent.preventDefault()
        onpoint({
          lat: lngLat.lat,
          lng: lngLat.lng,
          x: originalEvent.clientX,
          y: originalEvent.clientY,
        })
      }
      instance.on('contextmenu', pointed)

      unhook = () => {
        instance.off('movestart', started)
        instance.off('move', moved)
        instance.off('moveend', ended)
        instance.off('contextmenu', pointed)
      }

      // The tiles and the threads are painted with colours read once, so a change of theme hands them new ones.
      // The pins are plain CSS and follow on their own
      unwatch = watchTheme(() => {
        const palette = paletteFrom(element)
        instance.setStyle(parchmentStyle(key, lang, palette, kept.icons))
        kept.dark = palette.dark
        overlay?.repaint(threadPalette(element))
      })

      // In step with points, so a pin finds its marker by index
      const elements = points.map((pin) => {
        const marker = document.createElement('div')
        marker.className = 'trip-marker'
        marker.title = pin.title
        marker.setAttribute('aria-hidden', 'true')
        if (onselect) {
          marker.classList.add('clickable')
          marker.addEventListener('click', () => void select(pin.target))
        }
        mounted.push(mount(PushPin, {
          target: marker,
          props: {
            kind: pin.kind,
            text: pin.text,
            tilt: pin.tilt,
            color: pin.color,
          },
        }))
        // The marker is a zero-size box, so its top left corner is the needle tip
        placed.push(new maplibre.Marker({ element: marker, anchor: 'top-left', subpixelPositioning: true })
          .setLngLat([pin.lng, pin.lat])
          .addTo(instance))

        return marker
      })

      // A merged dot opens out when the map can still zoom in on it, and leads to its latest trip once it can't
      const pickCluster = (cluster: Cluster<Place>) => {
        const first = cluster.members[0]
        const camera = cluster.members.length > 1
          ? instance.cameraForBounds(boundsFor(cluster.members)!, {
              padding: fitPadding(0, 0),
              maxZoom: 14,
            })
          : undefined
        if (camera?.zoom !== undefined && camera.zoom > instance.getZoom() + 0.5) {
          instance.easeTo({ ...camera, animate: !reducedMotion() })
          return
        }

        void select(first.target)
      }

      // The dots merge by how close they are on screen, so they're laid again at every new zoom. They go in under the
      // pins, which stand over them where they share a place
      const layDots = () => {
        for (const marker of dots)
          marker.remove()
        dots.length = 0

        const clusters = clusterPlaces(spots, place => instance.project([place.lng, place.lat]))
        const shifts = spread(clusters)
        for (const [index, cluster] of clusters.entries()) {
          const element = dotElement(cluster)
          if (onselect) {
            element.classList.add('clickable')
            element.addEventListener('click', () => pickCluster(cluster))
          }

          const at = cluster.members.length === 1
            ? cluster.members[0]
            : instance.unproject([cluster.x, cluster.y])
          dots.push(new maplibre.Marker({
            element,
            offset: [shifts[index].x, shifts[index].y],
          })
            .setLngLat([at.lng, at.lat])
            .addTo(instance))
          elements[0]?.before(element)
        }
      }

      if (spots.length) {
        layDots()
        instance.on('zoomend', layDots)
        undot = () => instance.off('zoomend', layDots)
      }

      stage = {
        // The page keeps the wheel and one finger drags. The map wants Ctrl or Cmd with the wheel, or two fingers
        yieldScroll(yielding) {
          if (yielding)
            instance.cooperativeGestures.enable()
          else
            instance.cooperativeGestures.disable()
        },
        // Close enough to see the streets around it, and no further out than the map already is
        goTo({ lat, lng }, bottom, left) {
          instance.easeTo({
            center: [lng, lat],
            zoom: Math.max(instance.getZoom(), 10),
            offset: centreOffset(bottom, left),
            animate: !reducedMotion(),
          })
        },
        highlight(of) {
          overlay?.emphasize(of)
          for (const [index, pin] of points.entries())
            dim(elements[index], pinStrength(pin, of))
        },
        frame(trip, bottom, left, animate) {
          const shown = coverOf(trip)
          if (!shown.length)
            return

          const glide = animate && !reducedMotion()
          if (shown.length === 1) {
            instance.easeTo({
              center: [shown[0].lng, shown[0].lat],
              zoom: Math.max(instance.getZoom(), 8),
              offset: centreOffset(bottom, left),
              animate: glide,
            })
          }
          else {
            instance.fitBounds(boundsFor(shown)!, {
              maxZoom: 11,
              padding: fitPadding(bottom, left),
              animate: glide,
            })
          }
        },
        // Waits for the map to land on the trip, so it plays where I can see it
        trace(trip, steps, onstep) {
          if (landing)
            instance.off('moveend', landing)
          landing = undefined

          const play = () => {
            landing = undefined
            overlay?.trace(trip, steps, onstep)
          }
          if (trip !== null && instance.isMoving()) {
            landing = play
            instance.once('moveend', play)
          }
          else {
            play()
          }
        },
        rethread(next, key) {
          if (key === laid)
            return

          laid = key
          overlay?.destroy()
          overlay = lay(next)
        },
        edit(stretch) {
          const handles: MapLibreMarker[] = []
          const canvas = instance.getCanvas()
          const ink = untrack(() => stops[0]?.color) ?? ''
          const change = (next: StretchChange) => onstretch?.(next)

          // A stretch opened fresh is shown whole. One that comes back routed after a change stays where I was looking
          if (shownStretch !== stretch.key) {
            shownStretch = stretch.key
            const around = [
              ...stretch.places.map(place => place.at),
              ...stretch.legs.flatMap(leg => [
                ...leg.via,
                ...leg.path ?? [],
              ]),
            ].map(([lng, lat]) => ({ lat, lng }))
            const bounds = boundsFor(around)
            if (bounds) {
              // The page gives the map another height for this, and the fit has to go by that one
              instance.resize()
              instance.fitBounds(bounds, {
                maxZoom: 12,
                padding: fitPadding(untrack(() => reserveBottom), untrack(() => reserveLeft)),
                animate: !reducedMotion(),
              })
            }
          }

          const handle = (kind: string, at: LngLat, moved?: (point: LngLat) => void) => {
            const element = document.createElement('div')
            element.className = `leg-handle ${kind}`
            element.style.setProperty('--handle', ink)
            const marker = new maplibre.Marker({
              element,
              draggable: Boolean(moved),
            })
              .setLngLat(at)
              .addTo(instance)
            marker.on('dragend', () => {
              const { lng, lat } = marker.getLngLat()
              moved?.([lng, lat])
            })
            handles.push(marker)
            return { element, marker }
          }

          // The stops at the ends stay where the itinerary has them. Everything between moves, and a double click takes
          // it out
          for (const [index, place] of stretch.places.entries()) {
            if (place.fixed) {
              handle('end fixed', place.at)
              continue
            }

            const { element } = handle('end', place.at, at => change({ kind: 'move', index, at }))
            element.title = t('map.dropPlace')
            element.addEventListener('dblclick', () => change({ kind: 'remove', index }))
          }

          for (const [leg, { routed, via }] of stretch.legs.entries()) {
            if (!routed)
              continue

            for (const [index, bend] of via.entries()) {
              const { element } = handle('bend', bend, (at) => {
                const next = [...via]
                next[index] = at
                change({ kind: 'bend', leg, via: next })
              })
              element.title = t('map.dropBend')
              element.addEventListener('dblclick', () => change({
                kind: 'bend',
                leg,
                via: via.filter((_, at) => at !== index),
              }))
            }
          }

          // Each leg on screen the way it's drawn: along its roads, or straight through its points without any
          const lines = () => stretch.legs.map((leg, index) => (leg.path ?? [
            stretch.places[index].at,
            ...leg.via,
            stretch.places[index + 1].at,
          ]).map(point => instance.project(point)))

          const nearest = (event: MapMouseEvent | MapTouchEvent) => {
            let best: { leg: number, segment: number, distance: number } | null = null
            for (const [leg, line] of lines().entries()) {
              const { index, distance } = nearestSegment(line, event.point)
              if (distance <= GRAB && (!best || distance < best.distance))
                best = { leg, segment: index, distance }
            }
            return best
          }

          // Pressing on a leg pulls a new point out of it, carried along until it's let go. On a road or a trail it's a
          // bend the route goes through. On a train or a ferry it's a station, named from where it lands
          const grab = (event: MapMouseEvent | MapTouchEvent) => {
            if ('points' in event && event.points.length !== 1)
              return
            // A press on a handle or a pin bubbles up to the map too, and that one is the marker's own drag
            if (event.originalEvent.target instanceof Element && event.originalEvent.target.closest('.maplibregl-marker'))
              return
            const hit = nearest(event)
            if (!hit)
              return

            event.preventDefault()
            const leg = stretch.legs[hit.leg]
            const { marker } = handle(leg.routed
              ? 'bend'
              : 'end', [event.lngLat.lng, event.lngLat.lat])

            const touch = 'points' in event
            const follow = (move: MapMouseEvent | MapTouchEvent) => marker.setLngLat(move.lngLat)
            instance.on(touch ? 'touchmove' : 'mousemove', follow)
            instance.once(touch ? 'touchend' : 'mouseup', () => {
              instance.off(touch ? 'touchmove' : 'mousemove', follow)
              const { lng, lat } = marker.getLngLat()
              if (!leg.routed) {
                change({
                  kind: 'insert',
                  leg: hit.leg,
                  at: [lng, lat],
                })
                return
              }

              const line = lines()[hit.leg]
              const index = bendIndex(line, leg.via.map(point => instance.project(point)), hit.segment)
              const via = [...leg.via]
              via.splice(index, 0, [lng, lat])
              change({ kind: 'bend', leg: hit.leg, via })
            })
          }

          const hover = (event: MapMouseEvent) => {
            canvas.style.cursor = nearest(event)
              ? 'grab'
              : ''
          }

          instance.on('mousedown', grab)
          instance.on('touchstart', grab)
          instance.on('mousemove', hover)
          // A double click takes a point out, so it mustn't zoom the map as well
          instance.doubleClickZoom.disable()

          return () => {
            instance.off('mousedown', grab)
            instance.off('touchstart', grab)
            instance.off('mousemove', hover)
            canvas.style.cursor = ''
            if (interactive)
              instance.doubleClickZoom.enable()
            for (const marker of handles)
              marker.remove()
          }
        },
      }
    })()

    return () => {
      cancelled = true
      clearTimeout(folding)
      stage = undefined
      unwatch?.()
      unhook?.()
      undot?.()
      overlay?.destroy()
      for (const marker of [
        ...placed,
        ...dots,
      ])
        marker.remove()
      for (const component of mounted)
        void unmount(component)

      // Everything this page put on the map is off it again, and the map itself waits for the next page
      if (held)
        keepMap(held)
    }
  })

  $effect(() => {
    stage?.yieldScroll(letPageScroll && !expanded)
  })

  // The reserves are often measured after the map has fitted itself, and the focus moves when a pin or a list entry is
  // picked. Either way the map frames what's in focus again. The first pass after a build jumps, later ones glide
  let framed: Stage | undefined
  $effect(() => {
    const built = stage
    const trip = focus
    const bottom = reserveBottom
    const left = reserveLeft
    if (!built)
      return

    built.frame(trip, bottom, left, framed === built)
    framed = built
  })

  // A trip picked fresh plays itself out along the way I went, once the map has gone to it: into each stop in turn,
  // resting there as long as I stayed
  let traced: number | null = null
  $effect(() => {
    const built = stage
    const trip = focus
    if (!built || trip === traced)
      return

    traced = trip
    if (trip === null) {
      built.trace(null)
      return
    }

    const group = untrack(() => stops)
      .filter(pin => pin.tripId === trip)
      .sort((a, b) => a.position - b.position)
    const turns = dayTripTurns(untrack(() => dayTrips))
    const steps = tracePlan(group.map(pin => ({
      id: pin.id,
      days: pin.days ?? 1,
      turns: turns.get(pin.id),
    })))
    built.trace(trip, steps, step => ontrace?.(step === null
      ? null
      : steps[step].stop))
  })

  $effect(() => {
    const key = threaded
    stage?.rethread(untrack(() => threads), key)
  })

  // A new stretch to edit, or the same one back from the server routed again: its handles go where it is now
  $effect(() => {
    const built = stage
    const stretch = editing
    if (built && stretch)
      return built.edit(stretch)
  })

  // On its own, so scrolling the list only repaints and never moves the map
  $effect(() => {
    const of = strengths
    stage?.highlight(of)
  })

  // Declared after the framing above, so a spot asked for along with a new focus has the last word
  $effect(() => {
    const point = spot
    if (stage && point)
      stage.goTo(point, untrack(() => reserveBottom), untrack(() => reserveLeft))
  })

  // The sketch's pins get the same click as the live map's markers, added by hand so they stay out of the tab order too
  function clickable(target: PinTarget): Attachment<HTMLElement> {
    return (node) => {
      if (!onselect)
        return

      const pick = () => void select(target)
      node.addEventListener('click', pick)
      return () => node.removeEventListener('click', pick)
    }
  }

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
  const padding = $derived({
    ...PADDING,
    bottom: PADDING.bottom + reserveBottom,
    left: PADDING.left + reserveLeft,
  })
  // Like the live map, the sketch frames the trip in focus and lets the rest fall where they may, off the paper if need be
  const everything = $derived(places.length
    ? [
        ...pins,
        ...places,
      ]
    : pins)
  const inFrame = $derived(focus !== null && inFocus(focus).length
    ? inFocus(focus)
    : everything)
  const project = $derived(sketchProjection(inFrame, box.width, box.height, padding))
  const anchors = $derived(pins.map(pin => project(pin)))
  const heads = $derived(pins.map((pin, index) => headRect(pin.kind, anchors[index], pin.tilt)))

  // The sketch never zooms, so its dots merge once for the paper as it is
  const sketchDots = $derived.by(() => {
    const clusters = clusterPlaces(places, place => project(place))
    const shifts = spread(clusters)
    return clusters.map((cluster, index) => ({
      key: `${cluster.group}-${places.indexOf(cluster.members[0])}`,
      cluster,
      look: dotLook(cluster),
      anchor: { x: cluster.x + shifts[index].x, y: cluster.y + shifts[index].y },
    }))
  })

  const RANKS: Record<PinKind, number> = {
    main: 0,
    now: 1,
    minor: 2,
    someday: 3,
  }

  const labels = $derived.by(() => {
    const placed: (Rect | undefined)[] = pins.map(() => undefined)
    // Main stops pick their spots first, then the home pin, day trip pins and someday places
    const order = pins
      .map((pin, index) => ({ pin, index }))
      .filter(({ pin }) => pin.label)
      .toSorted((a, b) => RANKS[a.pin.kind] - RANKS[b.pin.kind])
    // Whatever lies over the left edge, so no label slides under it
    const panel = {
      x: 0,
      y: 0,
      width: reserveLeft,
      height: box.height,
    }
    const compass = {
      x: box.width - 56,
      y: box.height - 52,
      width: 44,
      height: 44,
    }
    const dotRects = sketchDots.map(({ anchor, look }) => ({
      x: anchor.x - look.size / 2,
      y: anchor.y - look.size / 2,
      width: look.size,
      height: look.size,
    }))
    const rects = placeLabels(order.map(({ pin, index }) => ({
      anchor: anchors[index],
      head: heads[index],
      width: labelWidths[index] || pin.label.length * 10 + 12,
      height: labelHeights[index] || 26,
    })), box, [
      ...heads,
      ...dotRects,
      compass,
      panel,
    ])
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
    const points = inFrame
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
      strengths: untrack(() => strengths),
    })
    overlay.emphasize(untrack(() => strengths))
    sketchLayer = overlay
    const unwatch = watchTheme(() => overlay.repaint(threadPalette(element)))

    return () => {
      unwatch()
      overlay.destroy()
      sketchLayer = undefined
    }
  })

  $effect(() => {
    const of = strengths
    sketchLayer?.emphasize(of)
  })
</script>

<svelte:window
  onkeydown={(event) => {
    if (expanded && event.key === 'Escape')
      void collapse()
  }}
/>

<div class="map {className}" class:sketch={!live} class:expandable class:expanded role="region" aria-label={t('map.label')}>
  {#if live}
    <div class="canvas" bind:this={container}></div>
  {:else}
    <div class="paper" bind:this={sketch} bind:clientWidth={width} bind:clientHeight={height}>
      <!-- The itinerary below the map carries the same stops for assistive tech -->
      <ul class="board" aria-hidden="true">
        {#each sketchDots as dot (dot.key)}
          {@const spot = at(dot.anchor)}
          <li>
            <span class="spot" class:clickable={Boolean(onselect)} style:left={spot.left} style:top={spot.top} title={dot.look.title} {@attach clickable(dot.cluster.members[0].target)}>
              <span class="place-dot centred" class:square={dot.look.square} class:planned={dot.look.planned} style:--dot={dot.look.color} style:--size="{dot.look.size}px">{dot.look.text}</span>
            </span>
          </li>
        {/each}
        {#each pins as pin, index (pin.key)}
          {@const spot = at(anchors[index])}
          {@const label = labels[index]}
          {@const strength = pinStrength(pin, strengths)}
          <li class:faded={strength < 1} class:small={strength < SMALL_BELOW} class:hidden={strength === 0} style:opacity={strength < 1
            ? Math.max(strength, 0.3)
            : null}>
            <span class="spot" class:clickable={Boolean(onselect)} style:left={spot.left} style:top={spot.top} title={pin.title} {@attach clickable(pin.target)}>
              <PushPin kind={pin.kind} text={pin.text} tilt={pin.tilt} color={pin.color} />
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
  {/if}
  <Compass class="compass" />
  {#if expandable || expanded}
    <button type="button" class="expand" title={t(expanded
      ? 'map.collapse'
      : 'map.expand')} aria-label={t(expanded
        ? 'map.collapse'
        : 'map.expand')} onclick={() => expanded
          ? void collapse()
          : expand()}>
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d={expanded
          ? 'M4 4l8 8M12 4l-8 8'
          : 'M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5l-4.5 4.5M2.5 13.5 7 9'} />
      </svg>
    </button>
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
      linear-gradient(color-mix(in srgb, var(--ink-soft) 9%, transparent) 1px, transparent 1px),
      linear-gradient(90deg, color-mix(in srgb, var(--ink-soft) 9%, transparent) 1px, transparent 1px),
      linear-gradient(color-mix(in srgb, var(--ink-soft) 4%, transparent) 1px, transparent 1px),
      linear-gradient(90deg, color-mix(in srgb, var(--ink-soft) 4%, transparent) 1px, transparent 1px),
      radial-gradient(ellipse at 85% 110%, color-mix(in srgb, var(--map-water) 55%, transparent), transparent 55%);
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

  // Pins of the trips that aren't in focus step back, on the live map and on the sketch
  .faded,
  .map :global(.trip-marker.faded) {
    filter: saturate(0.5);
  }

  // A trip the list has filtered out leaves the map altogether
  .hidden,
  .map :global(.trip-marker.hidden) {
    display: none;
  }

  // The push pin is a zero-size box at its needle tip, so scaling from its corner keeps the point where it was
  .small :global(.push-pin),
  .map :global(.trip-marker.small .push-pin) {
    transform: scale(0.45);
    transform-origin: 0 0;
  }

  .map :global(.trip-marker .push-pin),
  .board :global(.push-pin) {
    transition: transform 200ms ease-out, opacity 200ms ease-out;
  }

  .clickable,
  .map :global(.trip-marker.clickable) {
    cursor: pointer;
  }

  // The head swells a little under the pointer, so it reads as something to press
  .clickable :global(.head),
  .map :global(.trip-marker.clickable .head) {
    transition: scale 120ms ease-out;
  }

  .clickable:hover :global(.head),
  .map :global(.trip-marker.clickable:hover .head) {
    scale: 1.15;
  }

  // The ends and bends of the leg I'm dragging about: paper discs ringed in the trip's ink, the ends the bigger
  // A place someone has been: a disc in their colour, ringed in paper so dots that touch stay apart
  .map :global(.place-dot) {
    display: grid;
    place-items: center;
    width: var(--size);
    height: var(--size);
    box-sizing: border-box;
    border: 2px solid var(--paper);
    border-radius: 50%;
    background: var(--dot);
    box-shadow: 0 1px 2px rgb(0 0 0 / 30%);
    color: var(--paper);
    font-family: var(--font-type);
    font-size: 0.7rem;
    line-height: 1;
  }

  // Somewhere still to go: a ring in their colour, the paper showing through
  .map :global(.place-dot.planned) {
    border: 3px solid var(--dot);
    background: var(--paper);
    color: var(--dot);
  }

  // A second traveller in the same colour gets a square
  .map :global(.place-dot.square) {
    border-radius: 3px;
  }

  // On the sketch the spot is the point itself, and the dot sits centred on it
  .place-dot.centred {
    translate: -50% -50%;
  }

  .map :global(.place-dot.clickable),
  .clickable .place-dot {
    cursor: pointer;
    transition: scale 120ms ease-out;
  }

  .map :global(.place-dot.clickable:hover),
  .clickable:hover .place-dot {
    scale: 1.15;
  }

  .map :global(.leg-handle) {
    width: 0.85rem;
    height: 0.85rem;
    border: 2px solid var(--handle, var(--ink));
    border-radius: 50%;
    background: var(--paper);
    box-shadow: 0 1px 3px rgb(0 0 0 / 35%);
    cursor: grab;
    touch-action: none;

    // Small enough to see the line under it, with more to it for a finger
    @media (pointer: coarse) {
      &::after {
        content: '';
        position: absolute;
        inset: -0.8rem;
        border-radius: 50%;
      }
    }
  }

  .map :global(.leg-handle.end) {
    width: 1.15rem;
    height: 1.15rem;
    border-width: 3px;
  }

  // A stop at the end of the stretch, which stays where the itinerary has it
  .map :global(.leg-handle.fixed) {
    background: var(--handle, var(--ink));
    cursor: default;
  }

  .map :global(.leg-handle:active) {
    cursor: grabbing;
  }

  .label {
    z-index: 2;
    padding: 0.1rem 0.35rem;
    background: color-mix(in srgb, var(--paper) 82%, transparent);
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

  // Fills the 44px box the sketch's labels keep clear of, the compass rect in labels
  .map :global(.compass) {
    position: absolute;
    right: 0.75rem;
    bottom: 0.5rem;
    z-index: 2;
    width: 2.75rem;
    height: 2.75rem;
    color: var(--sepia);
    pointer-events: none;
  }

  // MapLibre's own controls come white with dark icons, whatever the page looks like
  .map :global(.maplibregl-ctrl-group),
  .map :global(.maplibregl-ctrl-attrib) {
    background-color: var(--paper-light);
    color: var(--ink);
  }

  .map :global(.maplibregl-ctrl-group button + button) {
    border-top-color: var(--line);
  }

  .map :global(.maplibregl-ctrl-icon),
  .map :global(.maplibregl-ctrl-attrib-button) {
    filter: invert(var(--invert));
  }

  .map :global(.maplibregl-ctrl-attrib a) {
    color: inherit;
  }

  // Above MapLibre's attribution button, which holds the bottom right corner
  .map:not(.sketch) :global(.compass) {
    bottom: 2.5rem;
  }

  // ── Over the whole screen, on a phone ──

  .expand {
    position: absolute;
    top: 0.6rem;
    right: 0.6rem;
    z-index: 3;
    display: none;
    place-items: center;
    width: 2.75rem;
    height: 2.75rem;
    padding: 0;
    border: 1px solid var(--line);
    background: var(--paper-light);
    box-shadow: var(--shadow);

    svg {
      width: 1.15rem;
      height: 1.15rem;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.5;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
  }

  // Small, the map is there to be glanced at: no zoom buttons or compass over it, just the way to the big one
  @media (max-width: 47.99rem) {
    .expandable .expand {
      display: grid;
    }

    .expandable:not(.expanded) {
      :global(.maplibregl-ctrl-top-right),
      :global(.compass) {
        display: none;
      }
    }
  }

  // Outranks the size each page gives its map. Not tied to a phone's width, since turning the phone sideways makes it
  // wider and there has to be a way out. The page raises whatever holds the map over its header
  .expanded {
    position: fixed;
    inset: 0;
    z-index: 40;
    height: 100dvh !important;
    aspect-ratio: auto !important;
    border: 0;
    border-radius: 0;
    transition: none !important;

    .expand {
      display: grid;
    }

    :global(.maplibregl-ctrl-top-right) {
      top: 3.6rem;
    }
  }
</style>
