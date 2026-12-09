import { Buffer } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import exifReader from 'exif-reader'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { heicToJpeg, upright } from './heic.ts'

// A 64x48 red card that sips turned into HEIC, shot on 9 May 2026 at 14:30 according to its EXIF
const sample = () => readFile(new URL('./fixtures/sample.heic', import.meta.url))

describe('heicToJpeg', () => {
  it('turns a HEIC into a JPEG of the same size', async () => {
    const jpeg = await heicToJpeg(await sample())
    const metadata = await sharp(jpeg).metadata()

    expect(metadata.format).toBe('jpeg')
    expect([metadata.width, metadata.height]).toEqual([64, 48])

    const { dominant } = await sharp(jpeg).stats()
    expect(dominant.r).toBeGreaterThan(dominant.b + 80)
  })

  it('carries the capture time across', async () => {
    const { exif } = await sharp(await heicToJpeg(await sample())).metadata()

    expect(exifReader(exif!).Photo?.DateTimeOriginal).toEqual(new Date('2026-05-09T14:30:00.000Z'))
  })

  it('keeps the HEIC\'s EXIF block and says the pixels are upright', async () => {
    const heic = await sample()
    const before = await sharp(heic).metadata()
    const after = await sharp(await heicToJpeg(heic)).metadata()

    expect(after.exif?.length).toBeGreaterThanOrEqual(before.exif!.length - 6)
    expect(after.orientation ?? 1).toBe(1)
  })

  it('sets a turned photo\'s orientation tag back to upright', async () => {
    const jpeg = await sharp({
      create: {
        width: 8,
        height: 4,
        channels: 3,
        background: '#000',
      },
    })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer()
    const block = Buffer.from((await sharp(jpeg).metadata()).exif!)
    expect(exifReader(block).Image?.Orientation).toBe(6)

    upright(block.subarray(6))
    expect(exifReader(block).Image?.Orientation).toBe(1)
  })

  it('refuses a file that only has the extension', async () => {
    await expect(heicToJpeg(await readFile(new URL('./heic.ts', import.meta.url)))).rejects.toThrow()
  })
})
