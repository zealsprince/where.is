import type { MessageKey } from '#lib/i18n/index.ts'
import type { Db } from './db/client.ts'
import { beforeEach, describe, expect, it } from 'vitest'
import { testDb } from './db/testing.ts'
import { createHome, deleteHome, homeIn, homeOn, listHomes, updateHome } from './homes.ts'
import { ValidationError } from './trips.ts'

let db: Db

beforeEach(async () => {
  db = await testDb()
})

async function expectInvalid(run: () => unknown, key: MessageKey) {
  try {
    await run()
  }
  catch (error) {
    expect(error).toBeInstanceOf(ValidationError)
    expect((error as ValidationError).key).toBe(key)
    return
  }
  throw new Error(`expected ${key}`)
}

describe('homes', () => {
  it('stores a home, trimmed, with or without coordinates', async () => {
    expect(await createHome(db, {
      name: ' Calgary ',
      country: 'Canada',
      lat: '51.05',
      lng: '-114.07',
      since: '2024-06-01',
    })).toMatchObject({
      name: 'Calgary',
      country: 'Canada',
      lat: 51.05,
      lng: -114.07,
      since: '2024-06-01',
    })
    expect(await createHome(db, { name: 'Bremen', since: '2019-03-01' })).toMatchObject({ country: null, lat: null, lng: null })
  })

  it('needs a place, a date and both coordinates or neither', async () => {
    await expectInvalid(() => createHome(db, { name: ' ', since: '2024-06-01' }), 'errors.placeRequired')
    await expectInvalid(() => createHome(db, { name: 'Calgary', since: '' }), 'errors.dateRequired')
    await expectInvalid(() => createHome(db, { name: 'Calgary', since: '2024' }), 'errors.invalidDate')
    await expectInvalid(() => createHome(db, { name: 'Calgary', lat: '51', since: '2024-06-01' }), 'errors.invalidCoordinates')
  })

  it('knows where I lived on a day: the last move by then, and nowhere before the first', async () => {
    await createHome(db, { name: 'Bremen', since: '2019-03-01' })
    await createHome(db, { name: 'Calgary', since: '2024-06-01' })
    await createHome(db, { name: 'Lisbon', since: '2030-01-01' })

    expect(await homeOn(db, '2018-01-01')).toBeUndefined()
    expect((await homeOn(db, '2023-12-31'))?.name).toBe('Bremen')
    expect((await homeOn(db, '2024-06-01'))?.name).toBe('Calgary')
    expect((await homeOn(db, '2026-11-29'))?.name).toBe('Calgary')
    expect((await listHomes(db)).map(home => home.name)).toEqual(['Lisbon', 'Calgary', 'Bremen'])

    // The same answers from a list already read
    const moves = await listHomes(db)
    expect(homeIn(moves, '2018-01-01')).toBeUndefined()
    expect(homeIn(moves, '2023-12-31')?.name).toBe('Bremen')
    expect(homeIn(moves, '2026-11-29')?.name).toBe('Calgary')
  })

  it('edits and removes', async () => {
    const home = await createHome(db, { name: 'Calgary', since: '2024-06-01' })

    expect(await updateHome(db, home.id, { name: 'Calgary', country: 'Canada', since: '2024-07-15' })).toMatchObject({ country: 'Canada', since: '2024-07-15' })
    expect(await updateHome(db, 999, { name: 'x', since: '2024-01-01' })).toBeUndefined()
    expect(await deleteHome(db, home.id)).toBe(true)
    expect(await deleteHome(db, home.id)).toBe(false)
  })
})
