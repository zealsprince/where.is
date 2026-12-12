import { describe, expect, it } from 'vitest'
import { clusterPlaces, DOT_ROOM, spread } from './clusters.ts'

const at = (place: { x: number, y: number }) => place

describe('clusterPlaces', () => {
  it('merges one group\'s places that crowd together and counts what they stand for', () => {
    const clusters = clusterPlaces([
      { group: 1, count: 1, x: 100, y: 100 },
      { group: 1, count: 3, x: 110, y: 100 },
      { group: 1, count: 1, x: 300, y: 300 },
    ], at, 30)

    expect(clusters.map(cluster => [cluster.members.length, cluster.count])).toEqual([
      [2, 4],
      [1, 1],
    ])

    // In the middle of its members, weighted by what each stands for
    expect(clusters[0].x).toBe(107.5)
    expect(clusters[1]).toMatchObject({ x: 300, y: 300 })
  })

  it('never merges the places of two groups, however close', () => {
    const clusters = clusterPlaces([
      { group: 1, count: 1, x: 100, y: 100 },
      { group: 2, count: 1, x: 100, y: 100 },
    ], at, 30)

    expect(clusters.map(cluster => cluster.group)).toEqual([1, 2])
  })

  it('keeps one group\'s planned places apart from where it has been, and merges the planned among themselves', () => {
    const clusters = clusterPlaces([
      { group: 1, count: 1, x: 100, y: 100 },
      {
        group: 1,
        count: 1,
        x: 101,
        y: 100,
        planned: true,
      },
      {
        group: 1,
        count: 1,
        x: 105,
        y: 100,
        planned: true,
      },
    ], at, 30)

    expect(clusters.map(cluster => [
      Boolean(cluster.planned),
      cluster.count,
    ])).toEqual([
      [false, 1],
      [true, 2],
    ])
  })
})

describe('spread', () => {
  it('lays dots of different groups that would overlap side by side, and leaves the rest alone', () => {
    const offsets = spread([
      { group: 1, x: 100, y: 100 },
      { group: 2, x: 102, y: 100 },
      { group: 1, x: 400, y: 400 },
    ])

    const placed = [100 + offsets[0].x, 102 + offsets[1].x]
    expect(placed[1] - placed[0]).toBe(DOT_ROOM)
    expect((placed[0] + placed[1]) / 2).toBe(101)
    expect(offsets[2]).toEqual({ x: 0, y: 0 })
  })

  it('lays one group\'s been and planned dots side by side', () => {
    const offsets = spread([
      { group: 1, x: 100, y: 100 },
      {
        group: 1,
        x: 100,
        y: 100,
        planned: true,
      },
    ])

    expect(100 + offsets[1].x - (100 + offsets[0].x)).toBe(DOT_ROOM)
  })
})
