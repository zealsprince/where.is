import { Buffer } from 'node:buffer'
import exifReader from 'exif-reader'
import decode from 'heic-decode'
import sharp from 'sharp'

// EXIF wants 2026:05:09 14:30:00
function exifTimestamp(date: Date) {
  return date.toISOString().slice(0, 19).replace('T', ' ').replaceAll('-', ':')
}

// The capture time is the one piece of EXIF the site reads, so it's the one piece that makes the trip across
async function takenAt(heic: Buffer) {
  try {
    const { exif } = await sharp(heic).metadata()
    const date = exif && exifReader(exif).Photo?.DateTimeOriginal

    return date instanceof Date && !Number.isNaN(date.getTime())
      ? date
      : null
  }
  catch {
    return null
  }
}

// HEIC gets decoded here and not on the server. sharp's own libvips ships without an HEVC decoder, and libheif in
// wasm peaks at about 540 MB on a 24 megapixel photo, more than the 512 MB machine has. libheif turns the pixels
// upright as it decodes, so the JPEG needs no orientation tag
export async function heicToJpeg(heic: Buffer) {
  const { width, height, data } = await decode({ buffer: heic })
  const taken = await takenAt(heic)

  const image = sharp(Buffer.from(data.buffer, data.byteOffset, data.byteLength), {
    raw: { width, height, channels: 4 },
  })

  return (taken
    ? image.withExif({
        IFD2: {
          DateTimeOriginal: exifTimestamp(taken),
        },
      })
    : image).jpeg({ quality: 92 }).toBuffer()
}
