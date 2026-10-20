import type { Locale, MessageKey, Params } from './index.ts'
import { getContext, setContext } from 'svelte'
import { createT, formatDate, formatDateRange, formatRelative } from './index.ts'

const KEY = Symbol('i18n')

export interface I18n {
  readonly locale: Locale
  t: (key: MessageKey, params?: Params) => string
  formatDate: (iso: string) => string
  formatDateRange: (start: string | null, end: string | null) => string
  formatRelative: (iso: string, now?: Date | string) => string
}

// Takes a getter so the context follows the layout data when it reloads
export function setI18n(locale: () => Locale) {
  const i18n: I18n = {
    get locale() {
      return locale()
    },
    t: (key, params) => createT(locale())(key, params),
    formatDate: iso => formatDate(locale(), iso),
    formatDateRange: (start, end) => formatDateRange(locale(), start, end),
    formatRelative: (iso, now) => formatRelative(locale(), iso, now),
  }
  setContext(KEY, i18n)
  return i18n
}

export function useI18n() {
  return getContext<I18n>(KEY)
}
