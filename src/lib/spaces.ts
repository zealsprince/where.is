// Whether anyone but me can have a space of their own on the site, set by SPACES. Off is the site as it always was
export const SPACE_MODES = ['off', 'invite', 'request', 'open'] as const

export type SpacesMode = typeof SPACE_MODES[number]

// Where someone stands on a space of their own: asked for one, have one, or had it taken away. Taking it away hides
// it and keeps everything in it
export const SPACE_STATES = ['requested', 'active', 'closed'] as const

export type SpaceState = typeof SPACE_STATES[number]

export const HANDLE_PATTERN = /^[a-z0-9-]{2,30}$/

// Every top-level page the site has, and a few names that would read as the site's own. A space lives at /@handle so
// none of these could clash with a route, but a traveller called admin would still look like the site talking
const RESERVED = new Set([
  'about',
  'admin',
  'api',
  'healthz',
  'help',
  'home',
  'invite',
  'letter',
  'locale',
  'login',
  'logout',
  'me',
  'owner',
  'photos',
  'portrait',
  'root',
  'settings',
  'site',
  'space',
  'spaces',
  'support',
  'system',
  'theme',
  'travellers',
  'trips',
  'unsubscribe',
  'view-as',
  'where',
  'where-is',
  'www',
])

export function normalizeHandle(value: string) {
  return value.trim().toLowerCase().replace(/^@/, '')
}

export function isHandle(value: string) {
  return HANDLE_PATTERN.test(value) && !RESERVED.has(value)
}

// A handle as it sits in the address, /@handle
export function spaceParam(handle: string) {
  return `@${handle}`
}

// Whose space a page is in, as the page says it: the traveller's name, or their handle when they've given none.
// Nothing when there's neither, and the page falls back to speaking as its owner
export function spaceName(space: { handle: string, name: string | null }): string
export function spaceName(space: { handle: string | null, name: string | null }): string | null
export function spaceName(space: { handle: string | null, name: string | null }) {
  if (space.name)
    return space.name

  return space.handle
    ? spaceParam(space.handle)
    : null
}
