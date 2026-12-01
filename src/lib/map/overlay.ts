import type { Strengths } from './emphasis.ts'
import type { Rope, ScreenPoint } from './rope.ts'
import type { Thread, ThreadKind, ThreadPalette } from './threads.ts'
import { strengthOf } from './emphasis.ts'
import { createRope, distance, isSettled, restingShape, setAnchors, setRestLength, step } from './rope.ts'
import { DAMPING, drawThreads, ITERATIONS, STEP_DT, SUBSTEPS, threadPhysics } from './threads.ts'

export interface OverlayOptions {
  // The element whose size the canvas covers
  target: HTMLElement
  // Puts the canvas in the page, under the pins
  insert: (canvas: HTMLCanvasElement) => void
  threads: readonly Thread[]
  project: (point: { lat: number, lng: number }, width: number, height: number) => ScreenPoint
  palette: ThreadPalette
  reducedMotion: boolean
}

interface Strand {
  kind: ThreadKind
  thread: Thread
  rope?: Rope
  physics: ReturnType<typeof threadPhysics>
}

// Keeps swinging this long after the map stops, so the last frames of a move are never skipped
const TAIL = 250
// The settling run uses heavy damping: it only needs the resting shape, not the swing on the way there
const SETTLE = { damping: 0.8, iterations: ITERATIONS, dt: STEP_DT }

export function threadOverlay({ target, insert, threads, project, palette: firstPalette, reducedMotion }: OverlayOptions) {
  const canvas = document.createElement('canvas')
  canvas.className = 'threads'
  canvas.setAttribute('aria-hidden', 'true')
  Object.assign(canvas.style, {
    position: 'absolute',
    inset: '0',
    width: '100%',
    height: '100%',
    pointerEvents: 'none',
  })
  insert(canvas)
  const ctx = canvas.getContext('2d')

  const strands: Strand[] = threads.map(thread => ({
    kind: thread.kind,
    thread,
    physics: threadPhysics(0),
  }))

  // Looked up once per palette and not once per frame. In step with strands
  let palette = firstPalette
  const inkOf = ({ color }: Thread) => color && palette.ink
    ? palette.ink(color)
    : color
  let inks = threads.map(inkOf)
  let width = target.clientWidth
  let height = target.clientHeight
  let dpr = 1
  let frame = 0
  let last = 0
  let carry = 0
  let moving = false
  let tailUntil = 0
  // How strongly each trip shows. Empty shows them all in full
  let strengths: Strengths = new Map()
  // The one trip whose legs out from home and back are drawn. Every trip's at once was too many ropes to swing
  let homeTrip: number | null = null
  const active = ({ kind, thread }: Strand) => kind !== 'home' || thread.tripId === homeTrip

  function size() {
    dpr = window.devicePixelRatio || 1
    canvas.width = Math.max(1, Math.round(width * dpr))
    canvas.height = Math.max(1, Math.round(height * dpr))
  }

  // Moves both ends of every thread to where their pins are now
  function anchor() {
    for (const strand of strands) {
      // A home leg nobody's looking at gets no rope until it's shown
      if (!active(strand))
        continue

      const a = project(strand.thread.from, width, height)
      const b = project(strand.thread.to, width, height)
      const chord = distance(a, b)
      strand.physics = threadPhysics(chord)
      if (!strand.rope) {
        strand.rope = createRope(a, b, { slack: strand.physics.slack })
        restingShape(strand.rope, 4000, { ...SETTLE, gravity: strand.physics.gravity, epsilon: strand.physics.epsilon })
        continue
      }
      setAnchors(strand.rope, a, b)
      setRestLength(strand.rope, chord * (1 + strand.physics.slack))
    }
  }

  function draw() {
    if (ctx) {
      drawThreads(ctx, strands.flatMap((strand, index) => {
        const { kind, rope, thread } = strand
        return rope && active(strand)
          ? [
              {
                kind,
                rope,
                color: inks[index],
                mode: thread.mode,
                strength: strengthOf(strengths, thread.tripId),
              },
            ]
          : []
      }), palette, dpr)
    }
  }

  function settle() {
    anchor()
    for (const strand of strands) {
      const { rope, physics } = strand
      if (rope && active(strand))
        restingShape(rope, 4000, { ...SETTLE, gravity: physics.gravity, epsilon: physics.epsilon })
    }
    draw()
  }

  function tick(now: number) {
    frame = 0
    carry += Math.min(now - (last || now - 1000 / 60), 100) / 1000
    last = now
    anchor()
    const steps = Math.min(Math.floor(carry / STEP_DT), SUBSTEPS * 2)
    carry = steps === SUBSTEPS * 2
      ? 0
      : carry - steps * STEP_DT
    for (let count = 0; count < steps; count++) {
      for (const strand of strands) {
        const { rope, physics } = strand
        if (rope && active(strand)) {
          step(rope, {
            gravity: physics.gravity,
            damping: DAMPING,
            iterations: ITERATIONS,
            dt: STEP_DT,
          })
        }
      }
    }
    draw()
    const busy = moving || now < tailUntil || strands.some(strand => strand.rope && active(strand) && !isSettled(strand.rope, strand.physics.epsilon))
    if (busy) {
      frame = requestAnimationFrame(tick)
    }
    else {
      last = 0
      carry = 0
    }
  }

  function wake() {
    if (reducedMotion) {
      settle()
      return
    }
    tailUntil = performance.now() + TAIL
    if (!frame)
      frame = requestAnimationFrame(tick)
  }

  const observer = new ResizeObserver(([entry]) => {
    width = entry.contentRect.width
    height = entry.contentRect.height
    size()
    // Redrawn right away, since resizing the canvas clears it
    if (reducedMotion) {
      settle()
    }
    else {
      anchor()
      draw()
      wake()
    }
  })

  size()
  settle()
  observer.observe(target)

  return {
    // A move in progress: pins have just been repositioned, so the ends follow them in the same frame
    move() {
      if (reducedMotion) {
        settle()
        return
      }
      anchor()
      draw()
      wake()
    },
    moving(value: boolean) {
      moving = value && !reducedMotion
      wake()
    },
    redraw: wake,
    // Shows the legs out from home and back for this trip only, or for none
    showHomes(tripId: number | null) {
      if (homeTrip === tripId)
        return
      homeTrip = tripId
      anchor()
      draw()
      wake()
    },
    // Brings some trips forward and lets the rest step back. Nothing moved, so one repaint does it
    emphasize(next: Strengths) {
      strengths = next
      draw()
    },
    // The theme changed under the canvas. Nothing moved, so one repaint in the new colours does it
    repaint(next: ThreadPalette) {
      palette = next
      inks = threads.map(inkOf)
      draw()
    },
    destroy() {
      cancelAnimationFrame(frame)
      frame = 0
      observer.disconnect()
      canvas.remove()
    },
  }
}

export type ThreadOverlay = ReturnType<typeof threadOverlay>
