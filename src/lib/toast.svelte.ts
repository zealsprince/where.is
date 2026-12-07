import type { Translate } from '#lib/i18n/index.ts'

export interface Toast {
  id: number
  text: string
  kind: 'ok' | 'error'
}

// A note that drifts in at the bottom of the window and goes again on its own. An error stays a little longer
const STAY_MS = 5000
const ERROR_STAY_MS = 9000

export const toasts = $state<Toast[]>([])
let next = 0

export function dismiss(id: number) {
  const at = toasts.findIndex(toast => toast.id === id)
  if (at >= 0)
    toasts.splice(at, 1)
}

export function toast(text: string, kind: Toast['kind'] = 'ok') {
  const id = ++next
  toasts.push({ id, text, kind })
  setTimeout(dismiss, kind === 'error'
    ? ERROR_STAY_MS
    : STAY_MS, id)
}

// What went wrong with a form that didn't come back as a success, in words. A thrown error would otherwise take the
// whole page over with the error screen, so the forms that can fail big ask for this instead
export function failureText(result: { type: string, status?: number, data?: Record<string, unknown> }, t: Translate) {
  if (result.type === 'error') {
    return result.status === 413
      ? t('errors.tooLarge')
      : t('errors.failed')
  }

  if (result.type === 'failure' && typeof result.data?.error === 'string')
    return result.data.error

  return t('errors.failed')
}
