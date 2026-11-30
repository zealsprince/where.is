// Where a form that can be sent from any page goes afterwards: the page it came from, as long as that's one of mine
export function backTo(referer: string | null, origin: string) {
  if (!referer)
    return '/'
  try {
    const target = new URL(referer)
    // A path starting with two slashes would be read as another host
    return target.origin === origin && !target.pathname.startsWith('//')
      ? target.pathname + target.search
      : '/'
  }
  catch {
    return '/'
  }
}
