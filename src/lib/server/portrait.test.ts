import { Buffer } from 'node:buffer'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ensureOwner } from './auth/owner.ts'
import { createDb } from './db/client.ts'
import { runMigrations } from './db/migrate.ts'
import { clearPortrait, PORTRAIT_KEY, portraitStamp, setPortrait } from './portrait.ts'
import { createLocalStorage } from './storage/client.ts'
import { ValidationError } from './trips.ts'

let db: ReturnType<typeof createDb>
let root: string

beforeEach(() => {
  db = createDb(':memory:')
  runMigrations(db)
  ensureOwner(db, 'me@example.com')
  root = mkdtempSync(join(tmpdir(), 'portrait-'))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('the passport photo', () => {
  it('is cut to the frame, stamped, and gone again when cleared', async () => {
    const storage = createLocalStorage(root)
    const buffer = await sharp({
      create: {
        width: 1200,
        height: 800,
        channels: 3,
        background: '#4a7',
      },
    }).jpeg().toBuffer()

    expect(portraitStamp(db)).toBeNull()

    await setPortrait(db, storage, { buffer, type: 'image/jpeg' })
    expect(portraitStamp(db)).toMatch(/^\d{4}-\d\d-\d\dT/)
    const stored = await sharp(join(root, PORTRAIT_KEY)).metadata()
    expect([stored.format, stored.width, stored.height]).toEqual(['webp', 480, 600])

    await clearPortrait(db, storage)
    expect(portraitStamp(db)).toBeNull()
    expect(existsSync(join(root, PORTRAIT_KEY))).toBe(false)
  })

  it('takes only the image types the site accepts', async () => {
    await expect(setPortrait(db, createLocalStorage(root), {
      buffer: Buffer.from('heic'),
      type: 'image/heic',
    }))
      .rejects
      .toBeInstanceOf(ValidationError)
    expect(portraitStamp(db)).toBeNull()
  })
})
