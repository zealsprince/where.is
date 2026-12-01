import type { Map as MapLibreMap } from 'maplibre-gl'

// What a map is built with and can't be given afterwards. A page that needs something else builds its own
export interface Build {
  key: string
  lang: string
  interactive: boolean
}

export interface KeptMap extends Build {
  map: MapLibreMap
  // The element MapLibre lives in. It moves from page to page with the map
  host: HTMLDivElement
  // The icon set it was built with, and the theme its colours were last read in
  icons: 'light' | 'dark'
  dark: boolean
}

// One live map for the whole visit. Leaving a page puts it here with every tile it has loaded, and the next page
// that shows a map picks it up, so going from one to the other doesn't start over on an empty sheet
let kept: KeptMap | undefined

export function takeMap(build: Build) {
  const found = kept
  if (!found || found.key !== build.key || found.lang !== build.lang || found.interactive !== build.interactive)
    return undefined

  kept = undefined
  return found
}

export function keepMap(held: KeptMap) {
  // Only the last map put away is worth holding on to
  kept?.map.remove()

  held.map.stop()
  held.host.remove()
  kept = held
}
