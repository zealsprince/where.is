// Finds the ISO 3166 code behind a country name, so a stop that only knows it's in "Georgia" can still fly a flag.
// The names come from two places: Nominatim, which answers in English, and whatever I typed into a form

// What people and maps call a place when it isn't what the browser's own list calls it
const ALIASES: Record<string, string> = {
  'usa': 'us',
  'united states of america': 'us',
  'uk': 'gb',
  'great britain': 'gb',
  'england': 'gb-eng',
  'scotland': 'gb-sct',
  'wales': 'gb-wls',
  'northern ireland': 'gb-nir',
  'turkey': 'tr',
  'turkiye': 'tr',
  'czech republic': 'cz',
  'holland': 'nl',
  'the netherlands': 'nl',
  'ivory coast': 'ci',
  'cote d ivoire': 'ci',
  'democratic republic of the congo': 'cd',
  'dr congo': 'cd',
  'republic of the congo': 'cg',
  'palestine': 'ps',
  'palestinian territory': 'ps',
  'hong kong': 'hk',
  'macau': 'mo',
  'macao': 'mo',
  'cape verde': 'cv',
  'swaziland': 'sz',
  'vatican': 'va',
  'the bahamas': 'bs',
  'the gambia': 'gm',
  'uae': 'ae',
  'south korea': 'kr',
  'north korea': 'kp',
  'russian federation': 'ru',
}

// Lowercase, no accents, and every run of punctuation down to one space, so Côte d'Ivoire and Cote d Ivoire meet
function normalize(name: string) {
  return name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replaceAll('&', ' and ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

const LETTERS = 'abcdefghijklmnopqrstuvwxyz'
const LOCALES = ['en', 'de']

let known: Map<string, string> | undefined

// Built the first time a name is asked for. Intl knows every region's name in both of the site's languages, which saves shipping a list
function names() {
  if (known)
    return known

  const table = new Map<string, string>()
  for (const locale of LOCALES) {
    const regions = new Intl.DisplayNames([locale], { type: 'region', fallback: 'none' })

    for (const first of LETTERS) {
      for (const second of LETTERS) {
        const name = regions.of((first + second).toUpperCase())
        if (!name)
          continue

        // Retired codes still have names: UK is the United Kingdom too. Intl.Locale turns them into the one in use
        const code = new Intl.Locale(`und-${first}${second}`).region?.toLowerCase() ?? first + second

        table.set(normalize(name), code)
        // "Myanmar (Burma)" answers to both, and to neither with the brackets left in
        const [main, alias] = name.split(/[()]/)
        if (alias) {
          table.set(normalize(main), code)
          table.set(normalize(alias), code)
        }
      }
    }
  }

  for (const [name, code] of Object.entries(ALIASES))
    table.set(name, code)

  known = table
  return table
}

// Lowercase, the way the flag files are named. Null for a name no list knows, and the page goes without a flag
export function countryCode(name: string | null | undefined) {
  if (!name)
    return null

  return names().get(normalize(name)) ?? null
}
