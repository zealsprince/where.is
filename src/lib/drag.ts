import type { Attachment } from 'svelte/attachments'

// Things picked up and set down by pointer: prints on a wall, rows in a list, photos in a picker. Each item carries
// data-drag with its id. A list takes items back at a spot among its own, and a zone takes them whole, like an entry's
// card taking a print. Lists and zones in the same group trade with each other.
//
// A mouse picks up after a short move. A finger has to hold still first, so a swipe still scrolls the page. The
// buttons beside each item stay for the keyboard and for pages without scripts.

export interface Drop {
  id: number
  // The key of the list it was dropped in
  list: string
  // The item it now sits ahead of, null at the end
  before: number | null
  // The item it was set down beside, before or after it, null in an empty list. A wall of runs goes by this one to
  // know which run it joined, since between two runs the spot alone can't say
  near: number | null
}

export type Spot = Omit<Drop, 'id' | 'list'>

interface ListOptions {
  group: string
  key: string
  // A grid reads left and right for the spot, a column up and down
  axis?: 'grid' | 'column'
  disabled?: boolean
  // Can be a save in flight. The print floats where it was dropped until it's back
  ondrop: (drop: Drop) => unknown
  // Files dragged in from the computer, set down at a spot. Left out, the list doesn't take them
  onfiles?: (files: File[], spot: Spot) => unknown
}

interface ZoneOptions {
  group: string
  disabled?: boolean
  ondrop: (id: number) => unknown
}

interface List extends ListOptions { el: HTMLElement }
interface Zone extends ZoneOptions { el: HTMLElement }

interface Place extends Spot {
  mark: DOMRect
  axis: 'grid' | 'column'
}

type Target = { zone: Zone } | ({ list: List } & Place)

const lists = new Set<List>()
const zones = new Set<Zone>()

// How far a mouse goes before it's a drag, how far a finger may wander while it's held, and how long it's held
const MOUSE_SLOP = 6
const TOUCH_SLOP = 10
const HOLD_MS = 350
// Near the top or bottom of the window the page scrolls under the print, faster the closer it gets
const EDGE = 48
const MAX_SCROLL = 18

let active: {
  id: number
  item: HTMLElement
  from: List
  ghost: HTMLElement
  mark: HTMLElement
  dx: number
  dy: number
  x: number
  y: number
  target: Target | null
  frame: number
  cancel: () => void
} | null = null

function items(list: List) {
  return [
    ...list.el.querySelectorAll<HTMLElement>('[data-drag]'),
  ].filter(item => item.closest('[data-drag-list]') === list.el)
}

function inside(rect: DOMRect, x: number, y: number, pad = 0) {
  return x >= rect.left - pad && x <= rect.right + pad && y >= rect.top - pad && y <= rect.bottom + pad
}

// The spot in a list nearest the pointer: which item it's beside and which side of it. The item being carried is
// left out, so the spot is where everything else would close up around it
function spotIn(list: List, x: number, y: number, carried: HTMLElement | null): Place {
  const axis = list.axis ?? 'grid'
  const others = items(list).filter(item => item !== carried)
  if (!others.length) {
    return {
      before: null,
      near: null,
      mark: list.el.getBoundingClientRect(),
      axis,
    }
  }

  let nearest = others[0]
  let best = Infinity
  for (const item of others) {
    const box = item.getBoundingClientRect()
    const distance = Math.hypot(x - (box.left + box.width / 2), y - (box.top + box.height / 2))
    if (distance < best) {
      best = distance
      nearest = item
    }
  }

  const box = nearest.getBoundingClientRect()
  const after = axis === 'grid'
    ? x > box.left + box.width / 2
    : y > box.top + box.height / 2
  const next = after
    ? others[others.indexOf(nearest) + 1]
    : nearest

  // A line down the gap in a grid, across it in a column
  const mark = axis === 'grid'
    ? new DOMRect(after ? box.right : box.left, box.top, 0, box.height)
    : new DOMRect(box.left, after ? box.bottom : box.top, box.width, 0)

  return {
    before: next
      ? Number(next.dataset.drag)
      : null,
    near: Number(nearest.dataset.drag),
    mark,
    axis,
  }
}

function find(x: number, y: number): Target | null {
  if (!active)
    return null
  const { group } = active.from

  for (const zone of zones) {
    if (zone.group === group && !zone.disabled && inside(zone.el.getBoundingClientRect(), x, y))
      return { zone }
  }

  for (const list of lists) {
    if (list.group === group && !list.disabled && inside(list.el.getBoundingClientRect(), x, y, 12)) {
      return {
        list,
        ...spotIn(list, x, y, active.item),
      }
    }
  }

  return null
}

function show(target: Target | null) {
  if (!active)
    return

  for (const zone of zones)
    zone.el.classList.toggle('drop-over', target !== null && 'zone' in target && target.zone === zone)

  markAt(active.mark, target && !('zone' in target)
    ? target
    : null)
}

function markAt(mark: HTMLElement, target: Place | null) {
  if (!target) {
    mark.hidden = true
    return
  }

  const rect = target.mark
  mark.hidden = false
  mark.dataset.axis = target.axis
  if (target.axis === 'grid') {
    mark.style.transform = `translate(${rect.x - 2}px, ${rect.y}px)`
    mark.style.width = '4px'
    mark.style.height = `${Math.max(rect.height, 24)}px`
  }
  else {
    mark.style.transform = `translate(${rect.x}px, ${rect.y - 2}px)`
    mark.style.width = `${Math.max(rect.width, 24)}px`
    mark.style.height = '4px'
  }
}

function follow(x: number, y: number) {
  if (!active)
    return

  active.x = x
  active.y = y
  active.ghost.style.transform = `translate(${x - active.dx}px, ${y - active.dy}px) rotate(-3deg)`
  active.target = find(x, y)
  show(active.target)
}

// Scrolls while the print is held near an edge, and keeps the spot under it right as the page moves
function scroll() {
  if (!active)
    return

  const { y } = active
  const step = y < EDGE
    ? -MAX_SCROLL * (1 - y / EDGE)
    : y > innerHeight - EDGE
      ? MAX_SCROLL * (1 - (innerHeight - y) / EDGE)
      : 0
  if (step) {
    scrollBy(0, step)
    follow(active.x, active.y)
  }
  active.frame = requestAnimationFrame(scroll)
}

function ghostOf(item: HTMLElement) {
  const picture = item.querySelector('img')
  const box = (picture ?? item).getBoundingClientRect()
  const ghost = picture
    ? picture.cloneNode() as HTMLElement
    : item.cloneNode(true) as HTMLElement

  ghost.removeAttribute('id')
  ghost.removeAttribute('loading')
  ghost.className = 'drag-ghost'
  ghost.style.width = `${box.width}px`
  ghost.style.height = `${box.height}px`
  document.body.append(ghost)
  return { ghost, box }
}

// The click that ends a drag would open the print or tick the box under it
function swallowClick() {
  const swallow = (event: Event) => {
    event.preventDefault()
    event.stopPropagation()
  }
  addEventListener('click', swallow, { capture: true, once: true })
  setTimeout(removeEventListener, 0, 'click', swallow, { capture: true })
}

function newMark() {
  const mark = document.createElement('div')
  mark.className = 'drag-mark'
  mark.hidden = true
  document.body.append(mark)
  return mark
}

function begin(list: List, item: HTMLElement, x: number, y: number) {
  const { ghost, box } = ghostOf(item)
  const mark = newMark()

  item.classList.add('drag-source')
  document.documentElement.classList.add('dragging')

  const keys = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      end(false)
    }
  }
  addEventListener('keydown', keys)

  active = {
    id: Number(item.dataset.drag),
    item,
    from: list,
    ghost,
    mark,
    dx: x - box.left,
    dy: y - box.top,
    x,
    y,
    target: null,
    frame: 0,
    cancel: () => removeEventListener('keydown', keys),
  }
  follow(x, y)
  active.frame = requestAnimationFrame(scroll)
}

async function end(commit: boolean) {
  if (!active)
    return

  const { id, item, from, ghost, mark, target, frame, cancel } = active
  active = null
  cancel()
  cancelAnimationFrame(frame)
  mark.remove()
  for (const zone of zones)
    zone.el.classList.remove('drop-over')
  document.documentElement.classList.remove('dragging')
  swallowClick()

  let done: unknown
  if (commit && target) {
    if ('zone' in target) {
      done = target.zone.ondrop(id)
    }
    else {
      // Set down where it already was, nothing to save
      const own = items(target.list)
      const next = own[own.indexOf(item) + 1]
      const unmoved = target.list === from && own.includes(item) && (next
        ? Number(next.dataset.drag)
        : null) === target.before
      if (!unmoved) {
        done = target.list.ondrop({
          id,
          list: target.list.key,
          before: target.before,
          near: target.near,
        })
      }
    }
  }

  if (done instanceof Promise) {
    ghost.classList.add('settling')
    await done.catch(() => {})
  }
  ghost.remove()
  item.classList.remove('drag-source')
}

function press(list: List, event: PointerEvent) {
  if (active || list.disabled || event.button !== 0 || !event.isPrimary)
    return

  const target = event.target as Element
  if (target.closest('input, select, textarea, button, summary, [data-no-drag]'))
    return
  const item = target.closest<HTMLElement>('[data-drag]')
  if (!item || item.closest('[data-drag-list]') !== list.el)
    return

  const startX = event.clientX
  const startY = event.clientY
  const touch = event.pointerType !== 'mouse'
  let x = startX
  let y = startY
  let timer = 0

  const move = (moved: PointerEvent) => {
    if (moved.pointerId !== event.pointerId)
      return
    x = moved.clientX
    y = moved.clientY

    if (active) {
      follow(x, y)
      return
    }

    const far = Math.hypot(x - startX, y - startY)
    if (touch && far > TOUCH_SLOP)
      stop()
    else if (!touch && far > MOUSE_SLOP)
      begin(list, item, x, y)
  }

  const up = (lifted: PointerEvent) => {
    if (lifted.pointerId !== event.pointerId)
      return
    const was = active !== null
    stop()
    if (was)
      void end(lifted.type === 'pointerup')
  }

  // Held long enough on a phone without the menu that would open on the photo
  const menu = (opened: Event) => opened.preventDefault()

  function stop() {
    clearTimeout(timer)
    removeEventListener('pointermove', move)
    removeEventListener('pointerup', up)
    removeEventListener('pointercancel', up)
    removeEventListener('contextmenu', menu)
  }

  addEventListener('pointermove', move)
  addEventListener('pointerup', up)
  addEventListener('pointercancel', up)
  if (touch) {
    addEventListener('contextmenu', menu)
    timer = window.setTimeout(() => {
      navigator.vibrate?.(8)
      begin(list, item, x, y)
    }, HOLD_MS)
  }
}

export function sortable(options: ListOptions): Attachment<HTMLElement> {
  return (el) => {
    const list: List = { ...options, el }
    lists.add(list)
    el.dataset.dragList = options.key

    // Set up again on the same element, as when the page's data reloads under a save, a drag from it carries on
    if (active?.from.el === el)
      active.from = list

    const down = (event: PointerEvent) => press(list, event)
    // A finger that's picked something up moves it, it doesn't scroll the page
    const pan = (event: TouchEvent) => {
      if (active)
        event.preventDefault()
    }
    // The browser's own image drag would take over from this one
    const native = (event: DragEvent) => {
      if ((event.target as Element).closest?.('[data-drag]'))
        event.preventDefault()
    }

    // Files from the computer, shown with the same line where they'd go
    let fileMark: HTMLElement | null = null
    const carriesFiles = (event: DragEvent) => Boolean(options.onfiles) && !list.disabled && Boolean(event.dataTransfer?.types.includes('Files'))
    const over = (event: DragEvent) => {
      if (!carriesFiles(event))
        return
      event.preventDefault()
      event.dataTransfer!.dropEffect = 'copy'
      fileMark ??= newMark()
      markAt(fileMark, spotIn(list, event.clientX, event.clientY, null))
    }
    const leave = (event: DragEvent) => {
      if (!el.contains(event.relatedTarget as Node | null)) {
        fileMark?.remove()
        fileMark = null
      }
    }
    const dropped = (event: DragEvent) => {
      if (!carriesFiles(event))
        return
      event.preventDefault()
      fileMark?.remove()
      fileMark = null

      const files = [
        ...event.dataTransfer!.files,
      ].filter(file => file.type.startsWith('image/'))
      if (files.length) {
        const { before, near } = spotIn(list, event.clientX, event.clientY, null)
        options.onfiles!(files, { before, near })
      }
    }

    el.addEventListener('pointerdown', down)
    el.addEventListener('touchmove', pan, { passive: false })
    el.addEventListener('dragstart', native)
    el.addEventListener('dragover', over)
    el.addEventListener('dragleave', leave)
    el.addEventListener('drop', dropped)
    return () => {
      lists.delete(list)
      fileMark?.remove()
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('touchmove', pan)
      el.removeEventListener('dragstart', native)
      el.removeEventListener('dragover', over)
      el.removeEventListener('dragleave', leave)
      el.removeEventListener('drop', dropped)
      // Only a list that's gone for good drops what was picked up from it. One being set up again takes it over above
      queueMicrotask(() => {
        if (active?.from === list && !el.isConnected)
          void end(false)
      })
    }
  }
}

export function dropZone(options: ZoneOptions): Attachment<HTMLElement> {
  return (el) => {
    const zone: Zone = { ...options, el }
    zones.add(zone)
    return () => {
      zones.delete(zone)
      el.classList.remove('drop-over')
    }
  }
}
