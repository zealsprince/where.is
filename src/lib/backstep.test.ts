import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { backStep } from './backstep.ts'

// Just enough of a browser's history: entries, where I am in them, and a popstate that comes a moment later
const page = vi.hoisted(() => ({
  entries: [{}] as object[],
  at: 0,
  refuses: false,
}))

vi.mock('$app/navigation', () => ({
  goto: async () => {
    if (page.refuses)
      return
    page.entries.splice(page.at + 1, Infinity, {})
    page.at++
  },
}))

const settle = () => new Promise(done => setTimeout(done, 5))

describe('backStep', () => {
  beforeEach(() => {
    page.entries = [{}, {}]
    page.at = 1
    page.refuses = false

    const events = new EventTarget()
    vi.stubGlobal('addEventListener', events.addEventListener.bind(events))
    vi.stubGlobal('removeEventListener', events.removeEventListener.bind(events))
    vi.stubGlobal('location', { href: 'https://example.com/trip' })
    vi.stubGlobal('history', {
      get state() {
        return page.entries[page.at]
      },
      back() {
        setTimeout(() => {
          page.at--
          events.dispatchEvent(new Event('popstate'))
        })
      },
    })
  })

  afterEach(() => vi.unstubAllGlobals())

  it('closes on Back and stays on the page', async () => {
    const close = vi.fn()
    const step = backStep(close)
    step.enter()
    await settle()
    expect(page.at).toBe(2)

    history.back()
    await settle()
    expect(close).toHaveBeenCalledOnce()

    // The close it caused asks to leave as well, and there's nothing left to take out
    await step.leave()
    await settle()
    expect(page.at).toBe(1)
  })

  it('takes its entry out when closed another way', async () => {
    const close = vi.fn()
    const step = backStep(close)
    step.enter()
    await settle()

    await step.leave()
    expect(page.at).toBe(1)
    expect(close).not.toHaveBeenCalled()
  })

  it('ends up open and one step in when closed and opened again at once', async () => {
    const close = vi.fn()
    const step = backStep(close)
    step.enter()
    void step.leave()
    step.enter()
    await settle()
    await settle()
    expect(page.at).toBe(2)
    expect(close).not.toHaveBeenCalled()
  })

  it('never goes back when nothing was pushed', async () => {
    page.refuses = true
    const step = backStep(vi.fn())
    step.enter()
    await step.leave()
    await settle()
    expect(page.at).toBe(1)
  })
})
