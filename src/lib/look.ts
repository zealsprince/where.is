// What a trip looks like wherever it shows up: the ink its stamps are struck in and the shape of its passport stamp.
// The first three inks are the site's own colours, the rest are picked to sit next to them on the same paper.
// These are the inks by day. app.scss holds the same values as --trip-* and swaps in lighter ones at night
export const INKS = {
  red: '#b5402f',
  navy: '#1f3a5f',
  green: '#3f6b4a',
  plum: '#7b3b5c',
  teal: '#2c6e73',
  ochre: '#a66a12',
  sepia: '#6b4f3a',
} as const

export type Ink = keyof typeof INKS

export const INK_NAMES = Object.keys(INKS) as [Ink, ...Ink[]]

// In the order a trip without a stamp of its own goes through them, so no two in a row are near relatives
export const STAMP_SHAPES = [
  'entry',
  'round',
  'ticket',
  'hex',
  'oval',
  'arch',
  'box',
  'scallop',
  'octagon',
] as const

export type StampShape = typeof STAMP_SHAPES[number]

// How I got there. A trip's mode marks its stamp and is the way every leg went unless a stop says otherwise
export const MODES = [
  'flight',
  'train',
  'road',
  'ship',
  'hike',
] as const

export type Mode = typeof MODES[number]

export const isMode = (value: unknown): value is Mode => MODES.includes(value as Mode)

// The ways a routing service can follow, and how it follows each: roads by car and trails on foot through
// OpenRouteService, track by rail through OpenRailRouting. The rest draw straight between their ends
export const PROFILES = {
  road: 'driving-car',
  hike: 'foot-hiking',
  train: 'rail',
} as const satisfies Partial<Record<Mode, string>>

export type Profile = typeof PROFILES[keyof typeof PROFILES]

export const ROUTED = Object.keys(PROFILES) as readonly Mode[]

export function profileOf(mode: Mode | null | undefined): Profile | null {
  return mode && mode in PROFILES
    ? PROFILES[mode as keyof typeof PROFILES]
    : null
}

// What cancels a date stamp, and the border the date is struck in. Nobody picks these: they come from an id, so a
// row of cards doesn't wear the same mark all the way down
export const POSTMARKS = ['wave', 'bars', 'ring', 'oval', 'dots'] as const

export type PostmarkKind = typeof POSTMARKS[number]

export const DATE_EDGES = ['dashed', 'pill', 'double', 'rule'] as const

export type DateEdge = typeof DATE_EDGES[number]

export interface DateMark {
  postmark: PostmarkKind
  edge: DateEdge
}

export function dateMark(id: number): DateMark {
  return {
    postmark: POSTMARKS[id % POSTMARKS.length],
    edge: DATE_EDGES[id % DATE_EDGES.length],
  }
}

export interface Look extends DateMark {
  ink: Ink
  // A reference to the ink's custom property, so it follows the theme. Anything that can't read one, a canvas say, runs it through cssColor first
  color: string
  stamp: StampShape
}

export const inkColor = (ink: Ink) => `var(--trip-${ink}, ${INKS[ink]})`

interface Styled {
  id: number
  ink?: string | null
  stamp?: string | null
  mode?: string | null
}

const isInk = (value: unknown): value is Ink => INK_NAMES.includes(value as Ink)
const isStamp = (value: unknown): value is StampShape => STAMP_SHAPES.includes(value as StampShape)

// The entry stamp is a tracing with an airplane in it, so a trip that went another way skips to the next shape
function fallbackStamp(id: number, mode: string | null | undefined): StampShape {
  const shape = STAMP_SHAPES[id % STAMP_SHAPES.length]
  return shape === 'entry' && isMode(mode) && mode !== 'flight'
    ? STAMP_SHAPES[(id + 1) % STAMP_SHAPES.length]
    : shape
}

// A trip I haven't styled takes its look from its id. Seven inks against nine shapes means 63 trips go by before a pair repeats
export function tripLook({ id, ink, stamp, mode }: Styled): Look {
  const chosen = isInk(ink)
    ? ink
    : INK_NAMES[id % INK_NAMES.length]

  return {
    ...dateMark(id),
    ink: chosen,
    color: inkColor(chosen),
    stamp: isStamp(stamp)
      ? stamp
      : fallbackStamp(id, mode),
  }
}
