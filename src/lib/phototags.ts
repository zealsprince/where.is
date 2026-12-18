// Where and when a photo was taken, read from its EXIF in the browser, so a day can be laid out from photos that never
// leave my computer. Covers the camera's JPEGs and the iPhone's HEICs, and nothing else in the tags
import type { PhotoPoint } from './photospots.ts'

const TIFF_MAGIC = 42
const EXIF_POINTER = 0x8769
const GPS_POINTER = 0x8825
const DATE_TIME_ORIGINAL = 0x9003
const GPS_LATITUDE_REF = 1
const GPS_LATITUDE = 2
const GPS_LONGITUDE_REF = 3
const GPS_LONGITUDE = 4

// Bytes per value of each TIFF field type, by its number
const TYPE_SIZES: Record<number, number> = {
  1: 1,
  2: 1,
  3: 2,
  4: 4,
  5: 8,
  7: 1,
  9: 4,
  10: 8,
}

interface Entry {
  type: number
  count: number
  // Where the value starts: in the entry itself when it fits in four bytes, else where the entry points
  at: number
}

export function photoTags(buffer: ArrayBuffer): PhotoPoint | null {
  const view = new DataView(buffer)
  const tiff = jpegTiff(view) ?? heicTiff(view)
  if (tiff === null)
    return null

  try {
    return readTiff(view, tiff)
  }
  catch {
    // A tag pointing past the bytes I have, from a cut-off read or a broken file
    return null
  }
}

// ── Finding the TIFF block ──

// A JPEG keeps it in an APP1 segment that starts with Exif and two zero bytes
function jpegTiff(view: DataView): number | null {
  if (view.byteLength < 4 || view.getUint16(0) !== 0xFFD8)
    return null

  let at = 2
  while (at + 4 <= view.byteLength) {
    const marker = view.getUint16(at)
    const length = view.getUint16(at + 2)
    if ((marker & 0xFF00) !== 0xFF00)
      return null
    if (marker === 0xFFE1 && at + 10 <= view.byteLength && text(view, at + 4, 4) === 'Exif')
      return at + 10
    // The image data starts here, and nothing after it is a header
    if (marker === 0xFFDA)
      return null
    at += 2 + length
  }
  return null
}

// A HEIC is a tree of boxes. The meta box lists its items, one of them Exif, and says where each one's bytes are
function heicTiff(view: DataView): number | null {
  if (view.byteLength < 12 || text(view, 4, 4) !== 'ftyp')
    return null

  const meta = boxes(view, 0, view.byteLength).find(box => box.type === 'meta')
  if (!meta)
    return null

  // meta is a full box, four bytes of version and flags before its children
  const children = boxes(view, meta.body + 4, meta.end)
  const iinf = children.find(box => box.type === 'iinf')
  const iloc = children.find(box => box.type === 'iloc')
  if (!iinf || !iloc)
    return null

  const id = exifItem(view, iinf)
  const start = id === null
    ? null
    : itemStart(view, iloc, id)
  if (start === null || start + 4 > view.byteLength)
    return null

  // The item opens with how far past its own four bytes the TIFF header sits
  return start + 4 + view.getUint32(start)
}

interface Box {
  type: string
  body: number
  end: number
}

function boxes(view: DataView, from: number, to: number): Box[] {
  const found: Box[] = []
  let at = from
  while (at + 8 <= to) {
    let size = view.getUint32(at)
    let body = at + 8
    if (size === 1) {
      size = Number(view.getBigUint64(at + 8))
      body += 8
    }
    else if (size === 0) {
      size = to - at
    }
    if (size < body - at)
      break

    found.push({
      type: text(view, at + 4, 4),
      body,
      end: Math.min(at + size, to),
    })
    at += size
  }
  return found
}

function exifItem(view: DataView, iinf: Box): number | null {
  const version = view.getUint8(iinf.body)
  const first = iinf.body + 4 + (version === 0
    ? 2
    : 4)
  for (const infe of boxes(view, first, iinf.end)) {
    if (infe.type !== 'infe')
      continue

    // Versions 2 and 3 name the item's type, two- and four-byte ids respectively
    const infeVersion = view.getUint8(infe.body)
    if (infeVersion < 2)
      continue
    const id = infeVersion === 2
      ? view.getUint16(infe.body + 4)
      : view.getUint32(infe.body + 4)
    const typeAt = infe.body + 4 + (infeVersion === 2
      ? 2
      : 4) + 2
    if (text(view, typeAt, 4) === 'Exif')
      return id
  }
  return null
}

function itemStart(view: DataView, iloc: Box, wanted: number): number | null {
  const version = view.getUint8(iloc.body)
  let at = iloc.body + 4
  const sizes = view.getUint16(at)
  at += 2
  const offsetSize = sizes >> 12
  const lengthSize = (sizes >> 8) & 0xF
  const baseSize = (sizes >> 4) & 0xF
  const indexSize = version === 0
    ? 0
    : sizes & 0xF

  const read = (size: number) => {
    const value = size === 0
      ? 0
      : size === 4
        ? view.getUint32(at)
        : size === 8
          ? Number(view.getBigUint64(at))
          : view.getUint16(at)
    at += size
    return value
  }

  const items = read(version < 2
    ? 2
    : 4)
  for (let item = 0; item < items; item++) {
    const id = read(version < 2
      ? 2
      : 4)
    // Only items stored in the file itself, which is every Exif item an iPhone writes
    const method = version === 0
      ? 0
      : read(2) & 0xF
    read(2)
    const base = read(baseSize)
    const extents = read(2)
    let start: number | null = null
    for (let extent = 0; extent < extents; extent++) {
      read(indexSize)
      const offset = read(offsetSize)
      read(lengthSize)
      start ??= base + offset
    }
    if (id === wanted) {
      return method === 0
        ? start
        : null
    }
  }
  return null
}

// ── Reading the tags ──

function readTiff(view: DataView, tiff: number): PhotoPoint | null {
  const order = text(view, tiff, 2)
  if (order !== 'II' && order !== 'MM')
    return null
  const little = order === 'II'
  if (view.getUint16(tiff + 2, little) !== TIFF_MAGIC)
    return null

  const ifd = (offset: number) => entries(view, tiff, tiff + offset, little)
  const root = ifd(view.getUint32(tiff + 4, little))
  const gpsAt = root.get(GPS_POINTER)
  const exifAt = root.get(EXIF_POINTER)
  if (!gpsAt || !exifAt)
    return null

  const gps = ifd(view.getUint32(gpsAt.at, little))
  const exif = ifd(view.getUint32(exifAt.at, little))
  const lat = degrees(view, gps.get(GPS_LATITUDE), gps.get(GPS_LATITUDE_REF), 'S', little)
  const lng = degrees(view, gps.get(GPS_LONGITUDE), gps.get(GPS_LONGITUDE_REF), 'W', little)
  const date = exif.get(DATE_TIME_ORIGINAL)
  if (lat === null || lng === null || !date || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0))
    return null

  // 2024:09:21 14:01:00 as the camera's own clock had it, with no zone to shift it by
  const match = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}:\d{2}:\d{2})/.exec(text(view, date.at, date.count))
  if (!match)
    return null

  return { lat, lng, takenAt: `${match[1]}-${match[2]}-${match[3]}T${match[4]}` }
}

function entries(view: DataView, tiff: number, at: number, little: boolean) {
  const found = new Map<number, Entry>()
  const count = view.getUint16(at, little)
  for (let index = 0; index < count; index++) {
    const entry = at + 2 + index * 12
    const type = view.getUint16(entry + 2, little)
    const values = view.getUint32(entry + 4, little)
    const size = (TYPE_SIZES[type] ?? 1) * values
    found.set(view.getUint16(entry, little), {
      type,
      count: values,
      at: size <= 4
        ? entry + 8
        : tiff + view.getUint32(entry + 8, little),
    })
  }
  return found
}

function degrees(view: DataView, value: Entry | undefined, ref: Entry | undefined, negative: string, little: boolean) {
  // Degrees, minutes and seconds, each a fraction of two four-byte numbers
  if (!value || value.type !== 5 || value.count < 3)
    return null

  const part = (index: number) => {
    const below = view.getUint32(value.at + index * 8 + 4, little)
    return below
      ? view.getUint32(value.at + index * 8, little) / below
      : Number.NaN
  }
  const result = part(0) + part(1) / 60 + part(2) / 3600
  if (!Number.isFinite(result))
    return null

  return ref && text(view, ref.at, 1).toUpperCase() === negative
    ? -result
    : result
}

function text(view: DataView, at: number, length: number) {
  let result = ''
  for (let index = 0; index < length && at + index < view.byteLength; index++) {
    const code = view.getUint8(at + index)
    if (code === 0)
      break
    result += String.fromCharCode(code)
  }
  return result
}
