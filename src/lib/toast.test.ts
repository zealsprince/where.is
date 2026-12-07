import { afterEach, describe, expect, it, vi } from 'vitest'
import { createT } from './i18n/index.ts'
import { dismiss, failureText, toast, toasts } from './toast.svelte.ts'

const t = createT('en')

describe('failureText', () => {
  it('says a body was too big to send when the server answered 413', () => {
    expect(failureText({ type: 'error', status: 413 }, t)).toBe(t('errors.tooLarge'))
  })

  it('passes a form\'s own error through and falls back for anything else', () => {
    expect(failureText({
      type: 'failure',
      data: { error: 'Nope' },
    }, t)).toBe('Nope')
    expect(failureText({ type: 'error', status: 500 }, t)).toBe(t('errors.failed'))
    expect(failureText({ type: 'failure', data: {} }, t)).toBe(t('errors.failed'))
  })
})

describe('toast', () => {
  afterEach(() => {
    vi.useRealTimers()
    toasts.splice(0)
  })

  it('goes again on its own, an error after longer', () => {
    vi.useFakeTimers()
    toast('Saved')
    toast('Broke', 'error')
    expect(toasts.map(note => note.text)).toEqual(['Saved', 'Broke'])

    vi.advanceTimersByTime(6000)
    expect(toasts.map(note => note.text)).toEqual(['Broke'])

    vi.advanceTimersByTime(4000)
    expect(toasts).toEqual([])
  })

  it('goes at once when dismissed', () => {
    toast('Saved')
    dismiss(toasts[0].id)
    expect(toasts).toEqual([])
  })
})
