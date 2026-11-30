import type { ScreenPoint } from './rope.ts'

export type PinKind = 'main' | 'minor' | 'now' | 'someday'

// What a clicked pin stands for: a stop or a someday place by id, and the trip a stop or day trip pin belongs to
export interface PinTarget {
  kind: PinKind
  id?: number
  tripId?: number
}

// head is the diameter, reach runs from the needle tip to the centre of the head, lean tilts the needle off vertical
export interface PinShape {
  head: number
  reach: number
  lean: number
}

export const PIN_SHAPES: Record<PinKind, PinShape> = {
  main: { head: 26, reach: 25, lean: 16 },
  minor: { head: 18, reach: 17, lean: 16 },
  now: { head: 26, reach: 25, lean: 16 },
  someday: { head: 20, reach: 19, lean: 16 },
}

// Pushed in by hand, so each one leans a little differently, alternating sides
const TILTS = [-4, 3, -2, 5, -5, 2]

export function tiltFor(index: number) {
  return TILTS[index % TILTS.length]
}

const radians = (degrees: number) => degrees * Math.PI / 180

// The head before the pin's tilt, up and to the left of the needle tip
export function headLean(kind: PinKind): ScreenPoint {
  const { reach, lean } = PIN_SHAPES[kind]
  return {
    x: -reach * Math.sin(radians(lean)),
    y: -reach * Math.cos(radians(lean)),
  }
}

// Centre of the head relative to the needle tip, with the tilt applied around the tip
export function headOffset(kind: PinKind, tilt = 0): ScreenPoint {
  const { x, y } = headLean(kind)
  const turn = radians(tilt)
  return {
    x: x * Math.cos(turn) - y * Math.sin(turn),
    y: x * Math.sin(turn) + y * Math.cos(turn),
  }
}
