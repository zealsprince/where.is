import type { ThreadPalette } from './threads.ts'
import { cssColor } from '../theme.ts'

// The thread colours as the element sees them, so an ink set on a wrapper reaches the canvas
export function threadPalette(element: Element): ThreadPalette {
  const styles = getComputedStyle(element)
  return {
    route: styles.getPropertyValue('--stamp').trim() || '#b5402f',
    shadow: styles.getPropertyValue('--shade').trim() || '#1f3a5f',
    daytrip: styles.getPropertyValue('--sepia').trim() || '#6b4f3a',
    paper: styles.getPropertyValue('--paper').trim() || '#f3ead8',
    ink: color => cssColor(styles, color),
  }
}
