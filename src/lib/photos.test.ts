import { describe, expect, it } from 'vitest'
import { photosByEntry } from './photos.ts'

describe('photosByEntry', () => {
  it('gathers photos under their entries, keeping where each sits in the whole list', () => {
    const byEntry = photosByEntry([
      { id: 1, entryId: 7 },
      { id: 2, entryId: null },
      { id: 3, entryId: 7 },
      { id: 4, entryId: 9 },
    ])

    expect(byEntry.get(7)?.map(({ id, index }) => [id, index])).toEqual([
      [1, 0],
      [3, 2],
    ])
    expect(byEntry.get(9)?.map(({ index }) => index)).toEqual([3])
    expect(byEntry.has(2)).toBe(false)
  })
})
