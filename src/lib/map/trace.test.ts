import { describe, expect, it } from 'vitest'
import { stayDays, tracePlan } from './trace.ts'

describe('stayDays', () => {
  it('counts until I left, or until the next stop, or the end of the trip', () => {
    expect(stayDays([
      { arriveOn: '2025-10-18', departOn: '2025-10-21' },
      { arriveOn: '2025-10-21', departOn: null },
      { arriveOn: '2025-10-28', departOn: null },
    ], '2025-11-07')).toEqual([3, 7, 10])
  })

  it('gives a stop without dates a day', () => {
    expect(stayDays([
      { arriveOn: null, departOn: null },
      { arriveOn: '2025-10-21', departOn: '2025-10-21' },
    ])).toEqual([1, 1])
  })
})

describe('tracePlan', () => {
  it('rests longer where I stayed longer and ends on the way home', () => {
    const plan = tracePlan([
      { id: 1, days: 1 },
      { id: 2, days: 4 },
    ])

    expect(plan.map(step => step.stop)).toEqual([1, 2, null])
    expect(plan[1].dwell).toBeGreaterThan(plan[0].dwell)
    expect(plan[2].dwell).toBe(0)
  })

  it('speeds a long trip up to fit', () => {
    const plan = tracePlan(Array.from({ length: 30 }, (_, index) => ({ id: index, days: 5 })))
    const total = plan.reduce((sum, step) => sum + step.travel + step.dwell, 0)

    expect(total).toBeCloseTo(16000)
  })
})
