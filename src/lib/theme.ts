export const THEMES = ['light', 'dark'] as const

export type Theme = typeof THEMES[number]

export const isTheme = (value: unknown): value is Theme => THEMES.includes(value as Theme)

export const THEME_COOKIE = 'theme'

// A year. Only the dark theme is ever remembered, light is what the site is without a cookie
export const THEME_MAX_AGE = 365 * 24 * 60 * 60

// The page's own colour, for the browser chrome around it. The same values as --paper by day and at night
export const PAGE_COLORS: Record<Theme, string> = {
  light: '#f3ead8',
  dark: '#1b1511',
}

// The switch writes the cookie itself, so changing theme never waits on the server. The same cookie the /theme
// route sets for a browser without scripts
export function rememberTheme(theme: Theme) {
  const secure = location.protocol === 'https:'
    ? '; Secure'
    : ''
  const cookie = theme === 'dark'
    ? `${THEME_COOKIE}=dark; Max-Age=${THEME_MAX_AGE}`
    : `${THEME_COOKIE}=; Max-Age=0`

  document.cookie = `${cookie}; Path=/; SameSite=Lax${secure}`
}

// Calls back when the switch has changed the colours on the page. For whatever paints with colours it read once,
// the map tiles and the threads on the canvas
export function watchTheme(changed: () => void) {
  const observer = new MutationObserver(changed)
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  })

  return () => observer.disconnect()
}

const REFERENCE = /^var\((--[\w-]+)(?:,([^)]+))?\)$/

// A canvas can't paint with var(--trip-teal, #2c6e73), so this looks the property up and hands back what it holds
export function cssColor(styles: CSSStyleDeclaration, value: string) {
  const [, name, fallback] = value.match(REFERENCE) ?? []
  if (!name)
    return value

  return styles.getPropertyValue(name).trim() || fallback?.trim() || value
}
