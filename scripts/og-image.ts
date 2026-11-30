// Draws static/og.png, the picture a link to the site gets in a chat when the page has no photo of its own.
// Run it again after changing the mark or the paper: node scripts/og-image.ts
import { Buffer } from 'node:buffer'
import { readFileSync } from 'node:fs'
import sharp from 'sharp'

// The size every large link preview is cropped from
const WIDTH = 1200
const HEIGHT = 630
const MARK = 360

const mark = readFileSync('src/lib/assets/favicon.svg', 'utf8')
  .replace('<svg ', `<svg width="${MARK}" height="${MARK}" `)

// A dashed luggage-tag border, like the invite on the front page
const frame = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">
  <rect width="100%" height="100%" fill="#f3ead8" opacity="0.55" />
  <rect x="36" y="36" width="${WIDTH - 72}" height="${HEIGHT - 72}" rx="6" fill="none" stroke="#cdbfa3" stroke-width="4" stroke-dasharray="18 12" />
</svg>`

await sharp('src/lib/assets/postal/paper.webp')
  .resize(512)
  .toBuffer()
  .then(paper => sharp({
    create: {
      width: WIDTH,
      height: HEIGHT,
      channels: 3,
      background: '#f3ead8',
    },
  })
    .composite([
      { input: paper, tile: true },
      {
        input: Buffer.from(frame),
      },
      {
        input: Buffer.from(mark),
        gravity: 'centre',
      },
    ])
    .png({ compressionLevel: 9, palette: true })
    .toFile('static/og.png'))
