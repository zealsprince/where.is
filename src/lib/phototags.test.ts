import { describe, expect, it } from 'vitest'
import { photoTags } from './phototags.ts'

// A little-endian TIFF block with the three tags the reader wants: 52° 13' 44.72" N, 21° 0' 16.58" W, and when
function tiff({ gps = true }: { gps?: boolean } = {}) {
  const view = new DataView(new ArrayBuffer(178))
  const ascii = (at: number, value: string) => [...value].forEach((char, index) => view.setUint8(at + index, char.charCodeAt(0)))
  const entry = (at: number, tag: number, type: number, count: number, value: number) => {
    view.setUint16(at, tag, true)
    view.setUint16(at + 2, type, true)
    view.setUint32(at + 4, count, true)
    view.setUint32(at + 8, value, true)
  }
  const rational = (at: number, parts: [number, number][]) => parts.forEach(([above, below], index) => {
    view.setUint32(at + index * 8, above, true)
    view.setUint32(at + index * 8 + 4, below, true)
  })

  ascii(0, 'II')
  view.setUint16(2, 42, true)
  view.setUint32(4, 8, true)

  // IFD0 points to the Exif and GPS directories
  view.setUint16(8, gps
    ? 2
    : 1, true)
  entry(10, 0x8769, 4, 1, 38)
  if (gps)
    entry(22, 0x8825, 4, 1, 56)

  view.setUint16(38, 1, true)
  entry(40, 0x9003, 2, 20, 110)

  view.setUint16(56, 4, true)
  entry(58, 1, 2, 2, 0)
  ascii(66, 'N')
  entry(70, 2, 5, 3, 130)
  entry(82, 3, 2, 2, 0)
  ascii(90, 'W')
  entry(94, 4, 5, 3, 154)

  ascii(110, '2024:09:21 14:01:00')
  rational(130, [
    [52, 1],
    [13, 1],
    [4472, 100],
  ])
  rational(154, [
    [21, 1],
    [0, 1],
    [1658, 100],
  ])
  return new Uint8Array(view.buffer)
}

function join(...parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

function bytes(...values: (number | string)[]) {
  return new Uint8Array(values.flatMap(value => typeof value === 'string'
    ? [...value].map(char => char.charCodeAt(0))
    : [value]))
}

const u16 = (value: number) => bytes(value >> 8, value & 0xFF)
const u32 = (value: number) => bytes(value >>> 24, (value >> 16) & 0xFF, (value >> 8) & 0xFF, value & 0xFF)
function box(type: string, ...body: Uint8Array[]) {
  const inner = join(...body)
  return join(u32(inner.length + 8), bytes(type), inner)
}

function jpeg(block: Uint8Array) {
  const app1 = join(bytes('Exif', 0, 0), block)
  return join(bytes(0xFF, 0xD8, 0xFF, 0xE0), u16(4), u16(0), bytes(0xFF, 0xE1), u16(app1.length + 2), app1, bytes(0xFF, 0xDA))
}

// The boxes an iPhone writes, cut down to the meta box and the Exif item it points into
function heic(block: Uint8Array) {
  const item = join(u32(6), bytes('Exif', 0, 0), block)
  const ftyp = box('ftyp', bytes('heic'), u32(0))
  const infe = box('infe', bytes(2, 0, 0, 0), u16(1), u16(0), bytes('Exif', 0))
  const iinf = box('iinf', bytes(0, 0, 0, 0), u16(1), infe)
  const ilocOf = (offset: number) => box('iloc', bytes(0, 0, 0, 0), u16(0x4400), u16(1), u16(1), u16(0), u16(1), u32(offset), u32(item.length))
  const metaOf = (offset: number) => box('meta', bytes(0, 0, 0, 0), iinf, ilocOf(offset))
  const before = ftyp.length + metaOf(0).length + 8
  return join(ftyp, metaOf(before), box('mdat', item))
}

const buffer = (data: Uint8Array) => data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
const WARSAW = { lat: 52 + 13 / 60 + 44.72 / 3600, lng: -(21 + 16.58 / 3600), takenAt: '2024-09-21T14:01:00' }

describe('photoTags', () => {
  it('reads where and when from a JPEG', () => {
    const tags = photoTags(buffer(jpeg(tiff())))

    expect(tags?.takenAt).toBe(WARSAW.takenAt)
    expect(tags?.lat).toBeCloseTo(WARSAW.lat, 9)
    expect(tags?.lng).toBeCloseTo(WARSAW.lng, 9)
  })

  it('finds the Exif item inside a HEIC', () => {
    const tags = photoTags(buffer(heic(tiff())))

    expect(tags?.takenAt).toBe(WARSAW.takenAt)
    expect(tags?.lat).toBeCloseTo(WARSAW.lat, 9)
  })

  it('has nothing for a photo without a position, a cut-off file or something else entirely', () => {
    expect(photoTags(buffer(jpeg(tiff({ gps: false }))))).toBeNull()
    expect(photoTags(buffer(heic(tiff()).slice(0, 120)))).toBeNull()
    expect(photoTags(buffer(bytes('GIF89a')))).toBeNull()
  })
})
