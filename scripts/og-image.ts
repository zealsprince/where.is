// Draws static/og.png, the picture a link to the site gets in a chat when the page has no photo of its own, and
// static/apple-touch-icon.png, the icon a phone puts on its home screen.
// Run it again after changing the mark or the paper: node scripts/og-image.ts
import { Buffer } from 'node:buffer'
import { readFileSync } from 'node:fs'
import sharp from 'sharp'

// The size every large link preview is cropped from
const WIDTH = 1200
const HEIGHT = 630
const MARK = 360

// iOS asks for 180 and cuts the corners itself, so the paper runs to the edge with no stamp outline
const TOUCH = 180
const TOUCH_MARK = 124

const drawing = readFileSync('src/lib/assets/mark.svg', 'utf8')
const sized = (size: number) => drawing.replace('<svg ', `<svg width="${size}" height="${size}" `)

// A dashed luggage-tag border, like the invite on the front page
const frame = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">
  <rect width="100%" height="100%" fill="#f3ead8" opacity="0.55" />
  <rect x="36" y="36" width="${WIDTH - 72}" height="${HEIGHT - 72}" rx="6" fill="none" stroke="#cdbfa3" stroke-width="4" stroke-dasharray="18 12" />
</svg>`

const GRAIN = 512

const paper = await sharp('src/lib/assets/postal/paper.webp')
  .resize(GRAIN)
  .toBuffer()

// A sheet of the site's paper with whatever goes on it laid over the grain
async function sheet(width: number, height: number, ...layers: string[]) {
  // sharp won't tile a piece larger than the sheet, so a small sheet gets a corner of the grain
  const grain = width < GRAIN || height < GRAIN
    ? await sharp(paper)
        .extract({
          left: 0,
          top: 0,
          width: Math.min(GRAIN, width),
          height: Math.min(GRAIN, height),
        })
        .png()
        .toBuffer()
    : paper

  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: '#f3ead8',
    },
  }).composite([
    { input: grain, tile: true },
    ...layers.map(layer => ({
      input: Buffer.from(layer),
      gravity: 'centre',
    })),
  ])
}

await (await sheet(WIDTH, HEIGHT, frame, sized(MARK)))
  .png({ compressionLevel: 9, palette: true })
  .toFile('static/og.png')

await (await sheet(TOUCH, TOUCH, sized(TOUCH_MARK)))
  .png({ compressionLevel: 9, palette: true })
  .toFile('static/apple-touch-icon.png')
