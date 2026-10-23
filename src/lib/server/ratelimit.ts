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

// Login, access requests and invite redemptions all share these limits. The email limit is
// per address and IP, so a stranger hammering my address can't lock me out from mine
export function allowSubmission(ip: string, email: string) {
  return allow(`ip:${ip}`, 20, WINDOW_MS) && allow(`email:${ip}:${email}`, 5, WINDOW_MS)
}

setInterval(() => {
  const cutoff = Date.now() - WINDOW_MS
  for (const [key, times] of hits) {
    if (times.every(time => time <= cutoff))
      hits.delete(key)
  }
}, WINDOW_MS).unref()
