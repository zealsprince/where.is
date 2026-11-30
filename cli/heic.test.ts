import { readFile } from 'node:fs/promises'
import exifReader from 'exif-reader'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { heicToJpeg } from './heic.ts'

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

  it('refuses a file that only has the extension', async () => {
    await expect(heicToJpeg(await readFile(new URL('./heic.ts', import.meta.url)))).rejects.toThrow()
  })
})
