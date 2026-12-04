import type { Attachment } from 'svelte/attachments'
import type { ScreenPoint } from './rope.ts'
import type { Thread } from './threads.ts'
import { watchTheme } from '../theme.ts'
import { threadOverlay } from './overlay.ts'
import { threadPalette } from './palette.ts'

// The map's threads strung between pins in a list instead. Each needle tip is an element inside the list marked
// data-tip with its index, and a thread's ends carry those indexes as their lat
export function strung(threads: readonly Thread[]): Attachment<HTMLElement> {
  return (element) => {
    if (!threads.length)
      return

    // Measured again only when the list changes size, which is what opening a form or a photo loading does
    let cached = {
      width: -1,
      height: -1,
      tips: new Map<number, ScreenPoint>(),
    }

    function tipsAt(width: number, height: number) {
      if (cached.width === width && cached.height === height)
        return cached.tips

      const box = element.getBoundingClientRect()
      const tips = new Map<number, ScreenPoint>()
      for (const tip of element.querySelectorAll<HTMLElement>('[data-tip]')) {
        const at = tip.getBoundingClientRect()
        tips.set(Number(tip.dataset.tip), {
          x: at.left - box.left - element.clientLeft,
          y: at.top - box.top - element.clientTop,
        })
      }

      cached = { width, height, tips }
      return tips
    }

    const overlay = threadOverlay({
      target: element,
      insert: canvas => element.prepend(canvas),
      threads,
      project: ({ lat }, width, height) => tipsAt(width, height).get(lat) ?? { x: 0, y: 0 },
      palette: threadPalette(element),
      // Always settled. follow() reads a moving end as the map panning, so a list growing under a rope would whip it
      // across the page instead of letting it hang
      reducedMotion: true,
    })
    const unwatch = watchTheme(() => overlay.repaint(threadPalette(element)))

    return () => {
      unwatch()
      overlay.destroy()
    }
  }
}
