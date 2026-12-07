import { describe, expect, it } from 'vitest'
import { groupBy } from './group.ts'

describe('groupBy', () => {
  it('keeps the keys in the order they first turn up and the items in theirs', () => {
    const rows = [
      { trip: 2, place: 'Kraków' },
      { trip: 1, place: 'Porto' },
      { trip: 2, place: 'Warsaw' },
    ]

    expect([
      ...groupBy(rows, row => row.trip),
    ]).toEqual([
      [
        2,
        [rows[0], rows[2]],
      ],
      [
        1,
        [rows[1]],
      ],
    ])
    expect(groupBy(rows, row => row.trip, row => row.place).get(2)).toEqual(['Kraków', 'Warsaw'])
  })
})
