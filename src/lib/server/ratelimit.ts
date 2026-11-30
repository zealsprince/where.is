import { isIPv6 } from 'node:net'

const hits = new Map<string, number[]>()

const WINDOW_MS = 15 * 60 * 1000

export function allow(key: string, limit: number, windowMs: number) {
  const now = Date.now()
  const recent = (hits.get(key) ?? []).filter(time => time > now - windowMs)
  if (recent.length >= limit) {
    hits.set(key, recent)
    return false
  }
  recent.push(now)
  hits.set(key, recent)
  return true
}

// A v6 customer is handed a whole /64 to draw addresses from. Counting each address would give them a fresh
// start as often as they liked, so the count goes on the network half
export function network(ip: string) {
  // An address with a v4 tail, like ::ffff:203.0.113.1, is one host and not a network of them
  if (!isIPv6(ip) || ip.includes('.'))
    return ip

  const [head, tail] = ip.split('::')
  const left = head
    ? head.split(':')
    : []
  const right = tail
    ? tail.split(':')
    : []
  const groups = tail === undefined
    ? left
    : [
        ...left,
        ...Array.from<string>({ length: 8 - left.length - right.length }).fill('0'),
        ...right,
      ]

  return `${groups.slice(0, 4).map(group => Number.parseInt(group, 16).toString(16)).join(':')}::/64`
}

// Login, access requests and invite redemptions all share these limits. The email limit is
// per address and IP, so a stranger hammering my address can't lock me out from mine
export function allowSubmission(ip: string, email: string) {
  const from = network(ip)
  return allow(`ip:${from}`, 20, WINDOW_MS) && allow(`email:${from}:${email}`, 5, WINDOW_MS)
}

setInterval(() => {
  const cutoff = Date.now() - WINDOW_MS
  for (const [key, times] of hits) {
    if (times.every(time => time <= cutoff))
      hits.delete(key)
  }
}, WINDOW_MS).unref()
