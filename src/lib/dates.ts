export function dateRange(start: string | null, end: string | null) {
  if (!start)
    return end ?? ''
  return end && end !== start
    ? `${start} to ${end}`
    : start
}
