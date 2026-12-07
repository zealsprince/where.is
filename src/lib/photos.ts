import { resolve } from '$app/paths'
import { groupBy } from './group.ts'

export function photoUrl(id: number, variant: 'large' | 'thumb') {
  return resolve('/photos/[id]/[variant]', {
    id: String(id),
    variant,
  })
}

// Thumbs fit inside 480x480, so the size attributes scale down from the stored large dimensions
export function thumbSize(photo: { width: number, height: number }) {
  const scale = Math.min(1, 480 / Math.max(photo.width, photo.height))
  return {
    width: Math.round(photo.width * scale),
    height: Math.round(photo.height * scale),
  }
}

// How many prints an entry lays on its card. The rest wait in the viewer
export const PILE = 3

export interface Print {
  // From where the pile sits, in rem
  x: number
  y: number
  // Degrees
  rotate: number
}

// Mulberry32. A seed always gives the same run, so a card keeps its pile from one visit to the next
function random(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6D2B79F5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Prints dropped on a card by hand, top one first: each its own tilt, and the ones under it pushed out to a side so a
// corner shows. The whole pile then moves back so its spread sits in the middle both ways. Nobody picks these, they come
// from the entry's id
export function scatter(seed: number, count: number): { shift: number, rise: number, prints: Print[] } {
  const next = random(seed)
  const between = (low: number, high: number) => low + (high - low) * next()
  const side = () => next() < 0.5
    ? -1
    : 1

  const prints = Array.from({
    length: Math.min(count, PILE),
  }, (_, index) => index === 0
    ? {
        x: 0,
        y: 0,
        rotate: between(-4, 4),
      }
    : {
        x: side() * between(0.5, 1.2) * index,
        y: side() * between(0.2, 0.7) * index,
        rotate: side() * between(3, 8),
      })

  const xs = prints.map(print => print.x)
  const shift = -(Math.min(...xs) + Math.max(...xs)) / 2
  const ys = prints.map(print => print.y)
  const rise = -(Math.min(...ys) + Math.max(...ys)) / 2

  return { shift, rise, prints }
}

// Where a print lies in the viewer's stack, depth 0 on top. It comes from the photo's id, so each print keeps its own
// lean and its own side as it works its way up, and only the top one sits nearly square to be looked at
export function stackPrint(id: number, depth: number): Print {
  const next = random(id)
  const between = (low: number, high: number) => low + (high - low) * next()
  const side = next() < 0.5
    ? -1
    : 1
  const lean = between(-1.5, 1.5)
  const x = between(0.6, 1.4)
  const y = between(0.3, 0.8)
  const rotate = between(3, 7)

  return depth === 0
    ? { x: 0, y: 0, rotate: lean }
    : { x: side * x * depth, y: y * depth, rotate: side * rotate }
}

// How a print hangs on the photo wall, from the photo's id: where the pin goes, along its top edge in percent and down
// from it in rem, how far the print sits off its spot, in rem, and its lean around that pin. Most are pinned near the
// middle and hang nearly straight. About one in four is pinned near a corner, and about one in four swings well to a side
export function wallPrint(id: number): Print & { pin: number, pinY: number } {
  const next = random(id)
  const between = (low: number, high: number) => low + (high - low) * next()
  const side = next() < 0.5
    ? -1
    : 1
  const swung = next() < 0.25
  const cornered = next() < 0.25
  const pin = cornered
    ? (next() < 0.5
        ? between(12, 22)
        : between(78, 88))
    : between(35, 65)

  return {
    pin,
    pinY: between(0.4, 1.1),
    x: between(-0.3, 0.3),
    y: between(0, 0.5),
    rotate: swung
      ? side * between(4, 7)
      : between(-2.5, 2.5),
  }
}

// Where the pin goes into the top print of a journal pile, in percent of its width and height. Away from the edges,
// in its upper part
export function pileSpot(seed: number) {
  const next = random(seed ^ 0x9E3779B9)
  return {
    x: 20 + 60 * next(),
    y: 6 + 24 * next(),
  }
}

// A trip's photos gathered under the entries they go with, in the trip's order. index is the photo's place in the
// whole list, which is what the viewer opens at
export function photosByEntry<Photo extends { entryId: number | null }>(photos: readonly Photo[]) {
  const indexed = photos.map((photo, index) => ({ ...photo, index }))
  return groupBy(indexed.filter(photo => photo.entryId !== null), photo => photo.entryId!)
}
