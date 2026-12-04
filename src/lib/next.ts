// Where to land after signing in. It rides along in a query string and comes back out of an email, so it's only
// ever a path on this site: anything that parses to another origin, or back into the sign-in pages, is dropped
const BASE = 'http://where.is'

export function safeNext(value: string | null | undefined) {
  if (!value?.startsWith('/'))
    return null

  const url = new URL(value, BASE)
  if (url.origin !== BASE || url.pathname.startsWith('/login'))
    return null

  return url.pathname + url.search
}

// The sign-in page, set to come back to the given path
export function loginPath(next: string | null | undefined, request = false): '/login' | `/login?${string}` {
  const back = safeNext(next)
  const parts = []
  if (request)
    parts.push('request')
  if (back && back !== '/')
    parts.push(`next=${encodeURIComponent(back)}`)

  return parts.length
    ? `/login?${parts.join('&')}`
    : '/login'
}
