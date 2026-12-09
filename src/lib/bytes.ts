// Sizes of storage, written the way people write them. A KB is 1024 bytes here, the way photo sizes read elsewhere on
// the site, and KiB, MiB and the rest mean the same

const NB = ' '

const UNITS = [
  ['TB', 1024 ** 4],
  ['GB', 1024 ** 3],
  ['MB', 1024 ** 2],
  ['KB', 1024],
  ['B', 1],
] as const

const SIZE = /^(\d+(?:[.,]\d+)?)\s*([a-z]*)$/i

const FACTORS: Record<string, number> = {
  '': 1,
  'b': 1,
  'k': 1024,
  'kb': 1024,
  'kib': 1024,
  'm': 1024 ** 2,
  'mb': 1024 ** 2,
  'mib': 1024 ** 2,
  'g': 1024 ** 3,
  'gb': 1024 ** 3,
  'gib': 1024 ** 3,
  't': 1024 ** 4,
  'tb': 1024 ** 4,
  'tib': 1024 ** 4,
}

// "2 GB", "500MB", "1,5 GB" or a plain number of bytes, as whole bytes. Null for anything else. A comma is the decimal
// point, as Germans write it, so there's no thousands separator to read
export function parseBytes(text: string): number | null {
  const match = text.trim().match(SIZE)
  if (!match)
    return null

  const factor = FACTORS[match[2].toLowerCase()]
  if (factor === undefined || (factor === 1 && /[.,]/.test(match[1])))
    return null

  const bytes = Math.round(Number(match[1].replace(',', '.')) * factor)
  return Number.isSafeInteger(bytes)
    ? bytes
    : null
}

// A size to read, like 1.2 GB or 340 MB, in the reader's own way of writing numbers
export function formatBytes(bytes: number, locale: string) {
  const [unit, size] = UNITS.find(([, size]) => bytes >= size) ?? UNITS.at(-1)!
  const value = new Intl.NumberFormat(locale, {
    maximumFractionDigits: size === 1
      ? 0
      : 1,
  }).format(bytes / size)
  return `${value}${NB}${unit}`
}

// The same, exactly, for a field that gets saved again as it reads. In the largest unit that takes it in two decimals
// at most, and in bytes when none does
export function exactBytes(bytes: number, locale: string) {
  const [unit, size] = UNITS.find(([, size]) => bytes >= size && (bytes * 100) % size === 0) ?? UNITS.at(-1)!
  const value = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 2,
    useGrouping: false,
  }).format(bytes / size)
  return `${value} ${unit}`
}
