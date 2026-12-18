// What a photo's file said about itself when it came in: the camera, how it was set, where it was and the file
// itself. Read once on upload, since only resized copies without any of it are kept. Every field is optional,
// as a screenshot or an edited export can carry none of it
export interface PhotoExif {
  make?: string
  model?: string
  lens?: string
  /** In mm, as the lens has it */
  focalLength?: number
  /** In mm, what it comes to on a full frame camera */
  focalLength35?: number
  /** The f-number */
  aperture?: number
  /** In seconds */
  exposure?: number
  iso?: number
  lat?: number
  lng?: number
  /** In metres above sea level */
  altitude?: number
  /** The capture time's offset from UTC, like +02:00. The time itself is the clock on the camera */
  offset?: string
  /** The file's own pixels, before any resizing */
  width?: number
  height?: number
  /** As sharp names it: jpeg, png or webp */
  format?: string
  /** The size of the file uploaded */
  bytes?: number
}

// A model usually starts with its maker's name already, as in Canon and Canon EOS R5. Apple's don't
export function cameraName(exif: PhotoExif) {
  const make = exif.make?.trim()
  const model = exif.model?.trim()
  if (!model)
    return make || null
  if (!make || model.toLowerCase().startsWith(make.toLowerCase().split(' ')[0]))
    return model
  return `${make} ${model}`
}

// Numbers and their units are held together by a no-break space, so a narrow print never splits ISO from 64
const NB = '\u00A0'

// A shutter faster than a second reads as the fraction it was set to, 1/125 s, and a slower one in seconds
export function exposureText(seconds: number) {
  if (seconds >= 1)
    return `${Number(seconds.toFixed(1))}${NB}s`
  return `1/${Math.round(1 / seconds)}${NB}s`
}

function trimmed(value: number, digits: number) {
  return String(Number(value.toFixed(digits)))
}

export function settingsText(exif: PhotoExif) {
  const focal = exif.focalLength && `${trimmed(exif.focalLength, 1)}${NB}mm`
  const full = exif.focalLength35 && exif.focalLength35 !== Math.round(exif.focalLength ?? 0)
    ? ` (${exif.focalLength35}${NB}mm)`
    : ''

  return [
    focal && focal + full,
    exif.aperture && `f/${trimmed(exif.aperture, 1)}`,
    exif.exposure && exposureText(exif.exposure),
    exif.iso && `ISO${NB}${exif.iso}`,
  ].filter(Boolean).join(', ') || null
}

export function coordinatesText(lat: number, lng: number) {
  const ns = lat < 0
    ? 'S'
    : 'N'
  const ew = lng < 0
    ? 'W'
    : 'E'
  return `${Math.abs(lat).toFixed(5)}° ${ns}, ${Math.abs(lng).toFixed(5)}° ${ew}`
}

export function bytesText(bytes: number) {
  if (bytes >= 1024 * 1024)
    return `${trimmed(bytes / 1024 / 1024, 1)}${NB}MB`
  return `${Math.max(1, Math.round(bytes / 1024))}${NB}KB`
}

export function sizeText(exif: PhotoExif) {
  const pixels = exif.width && exif.height
    ? `${exif.width}${NB}x${NB}${exif.height}${NB}px, ${trimmed(exif.width * exif.height / 1_000_000, 1)}${NB}MP`
    : null

  return [
    pixels,
    exif.format?.toUpperCase(),
    exif.bytes && bytesText(exif.bytes),
  ].filter(Boolean).join(', ') || null
}

// The offset as a reader would say it, UTC+2 or UTC-3:30. Plain UTC stays as it is
export function offsetText(offset: string) {
  const match = /^([+-])(\d{2}):(\d{2})$/.exec(offset)
  if (!match)
    return null

  const [, sign, hours, minutes] = match
  if (hours === '00' && minutes === '00')
    return 'UTC'
  return `UTC${sign}${Number(hours)}${minutes === '00'
    ? ''
    : `:${minutes}`}`
}

// The camera's clock with the offset it was set to, when it said. Formatted as UTC, since that's how the clock's
// reading is stored
export function takenText(locale: string, iso: string, offset?: string) {
  const time = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(iso))
  const zone = offset && offsetText(offset)
  return zone
    ? `${time} (${zone})`
    : time
}

export function mapLink(lat: number, lng: number) {
  return `https://www.openstreetmap.org/?mlat=${lat.toFixed(6)}&mlon=${lng.toFixed(6)}#map=16/${lat.toFixed(5)}/${lng.toFixed(5)}`
}

// How much of what the files say about themselves comes along on upload: all of it, all but where they were taken,
// or none of what the camera wrote. Their size and kind always stay, since they're about the file and not the camera
export const PHOTO_METADATA = ['keep', 'noPlace', 'none'] as const
export type PhotoMetadata = typeof PHOTO_METADATA[number]

const PLACE_KEYS = ['lat', 'lng', 'altitude'] as const satisfies readonly (keyof PhotoExif)[]
const CAMERA_KEYS = [
  ...PLACE_KEYS,
  'make',
  'model',
  'lens',
  'focalLength',
  'focalLength35',
  'aperture',
  'exposure',
  'iso',
  'offset',
] as const satisfies readonly (keyof PhotoExif)[]

// Takes where the photo was out, or everything the camera wrote. The keys go, so the stored JSON no longer has them
export function leaveOut(exif: PhotoExif, what: 'place' | 'camera'): PhotoExif {
  const keys: readonly string[] = what === 'place'
    ? PLACE_KEYS
    : CAMERA_KEYS
  return Object.fromEntries(Object.entries(exif).filter(([key]) => !keys.includes(key))) as PhotoExif
}

// The capture time as a datetime-local field shows it, to the second so a save that didn't touch it keeps it as it
// was. It's the camera's clock, kept as if it were UTC
export function takenInput(iso: string | null | undefined) {
  return iso?.slice(0, 19) ?? ''
}
