import { Buffer } from 'node:buffer'
import exifReader from 'exif-reader'
import decode from 'heic-decode'
import sharp from 'sharp'

const EXIF_HEADER = Buffer.from('Exif\0\0', 'binary')
// An APP1 segment's length field counts itself and is 16 bits
const MAX_APP1 = 0xFFFF - 2
const ORIENTATION = 0x0112

// The HEIC's whole EXIF block, as an APP1 payload: camera, settings, place and time all make the trip across, and
// the site reads them out on upload. libheif turns the pixels upright as it decodes, so the orientation tag is set
// back to upright, or the server would turn the photo a second time
async function exifBlock(heic: Buffer) {
  try {
    const { exif } = await sharp(heic).metadata()
    if (!exif)
      return null

    const block = Buffer.from(exif.subarray(0, 6).equals(EXIF_HEADER)
      ? exif
      : Buffer.concat([EXIF_HEADER, exif]))
    upright(block.subarray(EXIF_HEADER.length))
    return block
  }
  catch {
    return null
  }
}

// Walks the first IFD of a TIFF block for the orientation tag and sets it to 1, in place
export function upright(tiff: Buffer) {
  const little = tiff.toString('binary', 0, 2) === 'II'
  const u16 = (at: number) => little
    ? tiff.readUInt16LE(at)
    : tiff.readUInt16BE(at)
  const u32 = (at: number) => little
    ? tiff.readUInt32LE(at)
    : tiff.readUInt32BE(at)

  const ifd = u32(4)
  const count = u16(ifd)

  for (let entry = 0; entry < count; entry++) {
    const at = ifd + 2 + entry * 12
    if (u16(at) !== ORIENTATION)
      continue

    if (little)
      tiff.writeUInt16LE(1, at + 8)
    else
      tiff.writeUInt16BE(1, at + 8)
    return
  }
}

// After the JFIF header when there is one, where readers expect the EXIF segment
function withApp1(jpeg: Buffer, payload: Buffer) {
  const segment = Buffer.alloc(4)
  segment.writeUInt16BE(0xFFE1, 0)
  segment.writeUInt16BE(payload.length + 2, 2)

  const jfif = jpeg.readUInt16BE(2) === 0xFFE0
    ? 4 + jpeg.readUInt16BE(4)
    : 2

  return Buffer.concat([
    jpeg.subarray(0, jfif),
    segment,
    payload,
    jpeg.subarray(jfif),
  ])
}

// EXIF wants 2026:05:09 14:30:00
function exifTimestamp(date: Date) {
  return date.toISOString().slice(0, 19).replace('T', ' ').replaceAll('-', ':')
}

function takenAt(block: Buffer) {
  try {
    const date = exifReader(block).Photo?.DateTimeOriginal
    return date instanceof Date && !Number.isNaN(date.getTime())
      ? date
      : null
  }
  catch {
    return null
  }
}

// HEIC gets decoded here and not on the server. sharp's own libvips ships without an HEVC decoder, and libheif in
// wasm peaks at about 540 MB on a 24 megapixel photo, more than the 512 MB machine has
export async function heicToJpeg(heic: Buffer) {
  const { width, height, data } = await decode({ buffer: heic })
  const exif = await exifBlock(heic)

  const image = sharp(Buffer.from(data.buffer, data.byteOffset, data.byteLength), {
    raw: { width, height, channels: 4 },
  })

  if (exif && exif.length <= MAX_APP1)
    return withApp1(await image.jpeg({ quality: 92 }).toBuffer(), exif)

  // A block too big for one segment, which takes a maker note far longer than any phone's, still keeps its time
  const taken = exif && takenAt(exif)
  return (taken
    ? image.withExif({
        IFD2: {
          DateTimeOriginal: exifTimestamp(taken),
        },
      })
    : image).jpeg({ quality: 92 }).toBuffer()
}
