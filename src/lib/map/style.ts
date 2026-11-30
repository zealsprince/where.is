import type { Flavor } from '@protomaps/basemaps'
import type { StyleSpecification } from 'maplibre-gl'
import { layers, namedFlavor } from '@protomaps/basemaps'

export interface Palette {
  // Which of Protomaps' own flavours fills in whatever the tokens don't cover
  dark: boolean
  land: string
  landDeep: string
  water: string
  road: string
  park: string
  boundary: string
  label: string
  labelSoft: string
}

// Same values as the --map-* and paper tokens in app.scss, used when a token can't be read
export const DEFAULT_PALETTE: Palette = {
  dark: false,
  land: '#f3ead8',
  landDeep: '#e8dcc3',
  water: '#b9c4c9',
  road: '#cdbfa3',
  park: '#dfdcbc',
  boundary: '#6b4f3a',
  label: '#1f3a5f',
  labelSoft: '#6b4f3a',
}

const TOKENS: Record<Exclude<keyof Palette, 'dark'>, string> = {
  land: '--map-land',
  landDeep: '--map-deep',
  water: '--map-water',
  road: '--map-road',
  park: '--map-park',
  boundary: '--map-boundary',
  label: '--map-label',
  labelSoft: '--sepia',
}

export function paletteFrom(element: Element): Palette {
  const style = getComputedStyle(element)
  // color-scheme is set along with the night tokens, so it says which theme the element is in
  const palette = { ...DEFAULT_PALETTE, dark: style.colorScheme === 'dark' }
  for (const key of Object.keys(TOKENS) as (keyof typeof TOKENS)[]) {
    const value = style.getPropertyValue(TOKENS[key]).trim()
    if (value)
      palette[key] = value
  }
  return palette
}

const ROAD = /^(?:tunnel_|bridges_)?(?:other|minor|minor_service|minor_a|minor_b|link|major|highway)$/

export function parchmentFlavor(palette: Palette): Flavor {
  const base = namedFlavor(palette.dark
    ? 'dark'
    : 'light')
  const flavor: Flavor = { ...base }
  const colors = flavor as unknown as Record<string, unknown>

  for (const key of Object.keys(colors)) {
    if (key.endsWith('_casing') || key.includes('_casing_'))
      colors[key] = palette.landDeep
    else if (ROAD.test(key))
      colors[key] = palette.road
  }

  return {
    ...flavor,
    background: palette.land,
    earth: palette.land,
    water: palette.water,
    park_a: palette.park,
    park_b: palette.park,
    wood_a: palette.park,
    wood_b: palette.park,
    scrub_a: palette.park,
    scrub_b: palette.park,
    zoo: palette.park,
    glacier: palette.land,
    sand: palette.landDeep,
    beach: palette.landDeep,
    hospital: palette.landDeep,
    industrial: palette.landDeep,
    school: palette.landDeep,
    pedestrian: palette.landDeep,
    military: palette.landDeep,
    aerodrome: palette.landDeep,
    runway: palette.road,
    pier: palette.road,
    buildings: palette.road,
    railway: palette.road,
    boundaries: palette.boundary,
    roads_label_minor: palette.labelSoft,
    roads_label_minor_halo: palette.land,
    roads_label_major: palette.labelSoft,
    roads_label_major_halo: palette.land,
    ocean_label: palette.label,
    subplace_label: palette.labelSoft,
    subplace_label_halo: palette.land,
    city_label: palette.label,
    city_label_halo: palette.land,
    state_label: palette.labelSoft,
    state_label_halo: palette.land,
    country_label: palette.labelSoft,
    address_label: palette.labelSoft,
    address_label_halo: palette.land,
    pois: {
      blue: palette.labelSoft,
      green: palette.labelSoft,
      lapis: palette.labelSoft,
      pink: palette.labelSoft,
      red: palette.labelSoft,
      slategray: palette.labelSoft,
      tangerine: palette.labelSoft,
      turquoise: palette.labelSoft,
    },
    landcover: {
      barren: palette.land,
      farmland: palette.land,
      forest: palette.park,
      glacier: palette.land,
      grassland: palette.park,
      scrub: palette.park,
      urban_area: palette.landDeep,
    },
  }
}

const ASSETS = 'https://protomaps.github.io/basemaps-assets'

// The icons are a separate choice from the palette. A map that changes theme keeps the set it was built with, so
// the new style differs from the old one in colours alone and MapLibre repaints the tiles it has without
// laying them out or fetching them again
export function parchmentStyle(key: string, lang: string, palette: Palette, icons: 'light' | 'dark' = palette.dark
  ? 'dark'
  : 'light'): StyleSpecification {
  return {
    version: 8,
    glyphs: `${ASSETS}/fonts/{fontstack}/{range}.pbf`,
    sprite: `${ASSETS}/sprites/v4/${icons}`,
    sources: {
      protomaps: {
        type: 'vector',
        tiles: [`https://api.protomaps.com/tiles/v4/{z}/{x}/{y}.mvt?key=${encodeURIComponent(key)}`],
        maxzoom: 15,
        attribution: '<a href="https://protomaps.com">Protomaps</a> © <a href="https://openstreetmap.org/copyright">OpenStreetMap</a>',
      },
    },
    layers: layers('protomaps', parchmentFlavor(palette), { lang }),
  }
}
