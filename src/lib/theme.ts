export const THEMES = ['light', 'dark'] as const

export type Theme = typeof THEMES[number]

export const isTheme = (value: unknown): value is Theme => THEMES.includes(value as Theme)

// The page's own colour, for the browser chrome around it. The same values as --paper by day and at night
export const PAGE_COLORS: Record<Theme, string> = {
  light: '#f3ead8',
  dark: '#171c26',
}

export const prefersDark = () => matchMedia('(prefers-color-scheme: dark)').matches

// Calls back when the colours on the page may have changed: the switch was used, or the system went dark or light.
// For whatever paints with colours it read once, the map tiles and the threads on the canvas
export function watchTheme(changed: () => void) {
  const system = matchMedia('(prefers-color-scheme: dark)')
  const observer = new MutationObserver(changed)

  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  })
  system.addEventListener('change', changed)

  return () => {
    observer.disconnect()
    system.removeEventListener('change', changed)
  }
}

const REFERENCE = /^var\((--[\w-]+)(?:,([^)]+))?\)$/

// A canvas can't paint with var(--trip-teal, #2c6e73), so this looks the property up and hands back what it holds
export function cssColor(styles: CSSStyleDeclaration, value: string) {
  const [, name, fallback] = value.match(REFERENCE) ?? []
  if (!name)
    return value

  return styles.getPropertyValue(name).trim() || fallback?.trim() || value
}
