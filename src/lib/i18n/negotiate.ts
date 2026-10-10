import type { Locale } from './index.ts'
import { DEFAULT_LOCALE } from './index.ts'

export function pickLocale(acceptLanguage: string | null): Locale {
  if (!acceptLanguage)
    return DEFAULT_LOCALE

  const ranges = acceptLanguage.split(',')
    .map((part) => {
      const [tag, ...attributes] = part.trim().split(';')
      const q = attributes.map(attribute => attribute.trim()).find(attribute => attribute.startsWith('q='))
      return {
        language: tag.trim().toLowerCase().split('-')[0],
        q: q
          ? Number(q.slice(2))
          : 1,
      }
    })
    .filter(range => range.language && range.q > 0)
    .sort((a, b) => b.q - a.q)

  for (const { language } of ranges) {
    if (language === 'de' || language === 'en')
      return language
  }
  return DEFAULT_LOCALE
}
