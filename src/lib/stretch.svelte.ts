import type { TrackPoint } from './gpx.ts'
import type { Mode } from './look.ts'
import { layTrack } from './gpx.ts'
import { isMode, ROUTED } from './look.ts'
import { MAX_STATIONS } from './stations.ts'

export type LngLat = [number, number]

export interface StretchEnd {
  name: string
  lat: number | null
  lng: number | null
}

export interface Stretch {
  key: string
  segment: 'out' | 'arrive' | 'back' | 'day'
  stopId: number | null
  // The day trip a day stretch lays out
  dayTripId?: number | null
  // The stops at either end, fixed in place. The way out starts and the way home ends wherever I say, and a day trip
  // only starts and ends at its base until I move them
  start: StretchEnd | null
  end: StretchEnd | null
  mode: string | null
}

export interface StretchLegRow {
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
  via: LngLat[] | null
  path: LngLat[] | null
  recorded: boolean
  ascent: number | null
}

export interface Rung extends StretchEnd {
  key: number
  fixed: boolean
}

export interface Rail {
  key: number
  id: number | null
  mode: Mode
  label: string
  date: string
  via: LngLat[]
  path: LngLat[] | null
  // The path is a track I recorded, and track is one waiting to be sent
  recorded: boolean
  ascent: number | null
  track: LngLat[] | null
}

// What the map is handed to edit: every place and the legs between them
export interface StretchShape {
  key: string
  places: { at: LngLat, fixed: boolean }[]
  legs: { routed: boolean, via: LngLat[], path: LngLat[] | null }[]
}

// What I did to a stretch on the map
export type StretchChange
  = | { kind: 'move', index: number, at: LngLat }
    | { kind: 'remove', index: number }
    | { kind: 'insert', leg: number, at: LngLat }
    | { kind: 'bend', leg: number, via: LngLat[] }

// Sends the ladder off as JSON and comes back with what went wrong, or null once the page has the new legs
export type SendStretch = (stretch: Stretch, ladder: string) => Promise<string | null>

// One stretch of travel being edited, by the list and the map at once. Every change saves straight away and comes back
// from the server routed, so the two can never disagree with what's stored
export class StretchDraft {
  rungs = $state<Rung[]>([])
  legs = $state<Rail[]>([])
  // Whether the stretch has legs of its own yet. Until it does it's drawn as a straight line
  stored = $state(false)
  saving = $state(false)
  error = $state<string | null>(null)

  #next = 0
  #stretch: Stretch
  #chain: readonly StretchLegRow[] = []
  #home: StretchEnd | null = null
  readonly #send: SendStretch

  constructor(stretch: Stretch, send: SendStretch) {
    this.#stretch = stretch
    this.#send = send
  }

  get stretch() {
    return this.#stretch
  }

  // The legs as the page has them now, and where home is for an open end. Held back while a save is out, since the
  // page loads the saved legs before the save has finished
  load(stretch: Stretch, chain: readonly StretchLegRow[], home: StretchEnd | null) {
    this.#stretch = stretch
    this.#chain = chain
    this.#home = home
    if (!this.saving)
      this.#apply()
  }

  #apply() {
    const stretch = this.#stretch
    const chain = this.#chain
    const firstFixed = stretch.segment === 'arrive' || stretch.segment === 'back'
    const lastFixed = stretch.segment === 'arrive' || stretch.segment === 'out'
    const fallback: Mode = isMode(stretch.mode)
      ? stretch.mode
      : 'road'

    const ends: (StretchEnd | null)[] = chain.length
      ? [
          { name: chain[0].fromName, lat: chain[0].fromLat, lng: chain[0].fromLng },
          ...chain.map(leg => ({ name: leg.toName, lat: leg.toLat, lng: leg.toLng })),
        ]
      : [stretch.start ?? this.#home, stretch.end ?? this.#home]

    if (firstFixed && stretch.start)
      ends[0] = stretch.start
    if (lastFixed && stretch.end)
      ends[ends.length - 1] = stretch.end

    this.rungs = ends.map((end, index) => ({
      key: this.#next++,
      name: end?.name ?? '',
      lat: end?.lat ?? null,
      lng: end?.lng ?? null,
      fixed: (index === 0 && firstFixed) || (index === ends.length - 1 && lastFixed),
    }))
    this.legs = chain.length
      ? chain.map(leg => this.#rail(isMode(leg.mode)
          ? leg.mode
          : fallback, {
          id: leg.id,
          label: leg.label ?? '',
          date: leg.date ?? '',
          via: leg.via ?? [],
          path: leg.path,
          recorded: leg.recorded,
          ascent: leg.ascent,
        }))
      : [
          this.#rail(fallback),
        ]
    this.stored = chain.length > 0
  }

  #rail(mode: Mode, from: Partial<Rail> = {}): Rail {
    return {
      key: this.#next++,
      id: null,
      mode,
      label: '',
      date: '',
      via: [],
      path: null,
      recorded: false,
      ascent: null,
      track: null,
      ...from,
    }
  }

  // A track laid on the map as it's sent, so it shows before the save comes back
  #recorded(mode: Mode, line: LngLat[], ascent: number | null, from: Partial<Rail> = {}): Rail {
    return this.#rail(mode, {
      ...from,
      path: line,
      track: line,
      recorded: true,
      ascent,
    })
  }

  // Every place has a name to look up or a spot on the map to name it from
  get complete() {
    return this.rungs.every(rung => rung.name.trim() || (rung.lat !== null && rung.lng !== null))
  }

  // Only drawn once every place is on the map. A place I've just typed is, a moment later. Nothing either before the
  // page has loaded the legs in, when there are no places at all
  get shape(): StretchShape | null {
    if (this.rungs.length < 2 || this.rungs.some(rung => rung.lat === null || rung.lng === null))
      return null

    return {
      key: this.#stretch.key,
      places: this.rungs.map(rung => ({
        at: [rung.lng!, rung.lat!],
        fixed: rung.fixed,
      })),
      // A recorded track is already the way I went, so pulling on it drops a place rather than bending it
      legs: this.legs.map(leg => ({
        routed: ROUTED.includes(leg.mode) && !leg.recorded,
        via: leg.via,
        path: leg.path,
      })),
    }
  }

  get allBy(): Mode | null {
    const [first] = this.legs
    return first && this.legs.every(leg => leg.mode === first.mode)
      ? first.mode
      : null
  }

  async save() {
    if (this.saving || !this.complete)
      return

    const ladder = JSON.stringify({
      places: this.rungs.map(({ name, lat, lng }) => ({
        name: name.trim(),
        lat,
        lng,
      })),
      legs: this.legs.map(({ id, mode, label, date, via, track, ascent }) => ({
        id,
        mode,
        label,
        date,
        via,
        ...track && { track, ascent },
      })),
    })

    this.saving = true
    this.error = null
    try {
      this.error = await this.#send(this.#stretch, ladder)
    }
    finally {
      this.saving = false
      // Back to what's stored: the new legs when it went through, the old ones when it didn't
      this.#apply()
    }
  }

  apply(change: StretchChange) {
    switch (change.kind) {
      case 'move':
        return this.move(change.index, change.at)

      case 'remove':
        return this.remove(change.index)

      case 'insert':
        return this.insert(change.leg, { at: change.at })

      case 'bend':
        return this.bend(change.leg, change.via)
    }
  }

  // Each change below is made and saved in one go. One asked for while a save is out is dropped, since the page is about
  // to load legs that don't have it

  route() {
    return this.save()
  }

  mode(index: number, mode: Mode) {
    if (this.saving)
      return
    this.legs[index].mode = mode
    return this.save()
  }

  everyLeg(mode: Mode) {
    if (this.saving)
      return
    for (const leg of this.legs)
      leg.mode = mode
    return this.save()
  }

  details(index: number, label: string, date: string) {
    if (this.saving)
      return
    Object.assign(this.legs[index], { label, date })
    return this.save()
  }

  bend(index: number, via: LngLat[]) {
    if (this.saving)
      return
    this.legs[index].via = via
    return this.save()
  }

  // A place splits the leg it goes into, both halves going the way the whole one did. Typed in, it's looked up by
  // name. Dropped on the map, it's named from where it lies
  insert(index: number, place: { name: string } | { at: LngLat }) {
    if (this.saving)
      return

    const split = this.legs[index]
    const pieces = 'at' in place && split.recorded && split.path
      ? cut(split.path, place.at)
      : null
    const rung: Rung = 'at' in place
      ? {
          key: this.#next++,
          name: '',
          lat: place.at[1],
          lng: place.at[0],
          fixed: false,
        }
      : {
          key: this.#next++,
          name: place.name.trim(),
          lat: null,
          lng: null,
          fixed: false,
        }
    this.rungs.splice(index + 1, 0, rung)
    // A track cut in two keeps the way I went on both sides. How much of the climb fell on each side is lost with the
    // heights, which only the file had
    this.legs.splice(index, 1, ...pieces
      ? [
          this.#recorded(split.mode, pieces[0], null, { label: split.label, date: split.date }),
          this.#recorded(split.mode, pieces[1], null),
        ]
      : [
          this.#rail(split.mode, { label: split.label, date: split.date }),
          this.#rail(split.mode),
        ])
    return this.save()
  }

  // Moved on the map, a place keeps its name. Renamed, it's somewhere new and looked up again
  move(index: number, at: LngLat) {
    if (this.saving || this.rungs[index].fixed)
      return
    Object.assign(this.rungs[index], { lat: at[1], lng: at[0] })
    return this.save()
  }

  rename(index: number, name: string) {
    if (this.saving || this.rungs[index].fixed || !name.trim())
      return
    Object.assign(this.rungs[index], {
      name: name.trim(),
      lat: null,
      lng: null,
    })
    return this.save()
  }

  // Taking a place out joins the legs either side of it. An open end just loses its leg
  remove(index: number) {
    if (this.saving || this.rungs[index].fixed || this.rungs.length <= 2)
      return

    this.rungs.splice(index, 1)
    if (index === 0) {
      this.legs.splice(0, 1)
    }
    else if (index === this.legs.length) {
      this.legs.splice(-1, 1)
    }
    else {
      const [before, after] = this.legs.slice(index - 1, index + 1)
      const kept = { label: before.label, date: before.date }
      this.legs.splice(index - 1, 2, before.recorded && after.recorded && before.path && after.path
        ? this.#recorded(before.mode, [
            ...before.path,
            ...after.path,
          ], before.ascent !== null && after.ascent !== null
            ? before.ascent + after.ascent
            : null, kept)
        : this.#rail(before.mode, kept))
    }
    return this.save()
  }

  // A file's track over the whole stretch, from a watch or an app. Each day it recorded ends at a new place, unless
  // the places in between are there already, when it's cut at them instead. Comes back with what stopped it
  lay(segments: readonly TrackPoint[][]): 'errors.trackEmpty' | 'errors.trackUnplaced' | 'errors.tooManyStations' | null {
    if (this.saving)
      return null
    if (!segments.length)
      return 'errors.trackEmpty'
    if (this.rungs.some(rung => rung.lat === null || rung.lng === null))
      return 'errors.trackUnplaced'

    const between = this.rungs.slice(1, -1).map(rung => ({ lat: rung.lat!, lng: rung.lng! }))
    const { stops, pieces } = layTrack(segments, between)
    if (this.rungs.length - 2 + stops.length > MAX_STATIONS)
      return 'errors.tooManyStations'

    this.rungs.splice(1, 0, ...stops.map(([lng, lat]) => ({
      key: this.#next++,
      name: '',
      lat,
      lng,
      fixed: false,
    })))
    const old = this.legs
    this.legs = pieces.map((piece, index) => {
      const was = old.length === pieces.length
        ? old[index]
        : old[0]
      return this.#recorded(was.mode, piece.line, piece.ascent, old.length === pieces.length
        ? { id: was.id, label: was.label, date: was.date }
        : {})
    })
    void this.save()
    return null
  }

  // Places I passed through, say from where a day's photos were taken, dropped in between the two ends in order.
  // Every leg starts out by the stretch's own mode, to be changed one by one
  place(points: readonly StretchEnd[]): 'errors.tooManyStations' | null {
    if (this.saving || !points.length)
      return null
    if (points.length > MAX_STATIONS)
      return 'errors.tooManyStations'

    const first = this.rungs[0]
    const last = this.rungs.at(-1)!
    this.rungs = [
      first,
      ...points.map(point => ({
        key: this.#next++,
        name: point.name,
        lat: point.lat,
        lng: point.lng,
        fixed: false,
      })),
      last,
    ]

    const mode = this.legs[0]?.mode ?? (isMode(this.#stretch.mode)
      ? this.#stretch.mode
      : 'road')
    this.legs = Array.from({ length: this.rungs.length - 1 }, () => this.#rail(mode))
    void this.save()
    return null
  }

  // Back to a way the routing service finds. Sent without its id, the leg can't keep the track it had
  forget(index: number) {
    if (this.saving)
      return
    Object.assign(this.legs[index], {
      id: null,
      path: null,
      recorded: false,
      ascent: null,
      track: null,
    })
    return this.save()
  }
}

// A line split where it passes closest to a point, the point joining both halves. Never at an end, where one half
// would be a single point, and not at all when the line is too short to split
function cut(line: readonly LngLat[], [lng, lat]: LngLat): [LngLat[], LngLat[]] | null {
  if (line.length < 3)
    return null

  let nearest = 1
  let best = Infinity
  for (const [index, [x, y]] of line.slice(0, -1).entries()) {
    if (index === 0)
      continue
    const far = (x - lng) ** 2 + (y - lat) ** 2
    if (far < best) {
      best = far
      nearest = index
    }
  }

  return [
    [
      ...line.slice(0, nearest + 1),
    ],
    [
      ...line.slice(nearest),
    ],
  ]
}
