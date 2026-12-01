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

export interface Look {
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
}

const isInk = (value: unknown): value is Ink => INK_NAMES.includes(value as Ink)
const isStamp = (value: unknown): value is StampShape => STAMP_SHAPES.includes(value as StampShape)

// A trip I haven't styled takes its look from its id. Seven inks against nine shapes means 63 trips go by before a pair repeats
export function tripLook({ id, ink, stamp }: Styled): Look {
  const chosen = isInk(ink)
    ? ink
    : INK_NAMES[id % INK_NAMES.length]

  return {
    ink: chosen,
    color: inkColor(chosen),
    stamp: isStamp(stamp)
      ? stamp
      : STAMP_SHAPES[id % STAMP_SHAPES.length],
  }
}
