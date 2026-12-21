import type { ActionResult } from '$app/forms'
import { applyAction, deserialize } from '$app/forms'
import { invalidateAll } from '$app/navigation'

// A form action posted from a script, the way its own form would post it. A list of values goes in as repeated
// fields, and files go as files. Gone through, the page's data loads again. Turned away, the page's form gets the failure as a form post
// would. What comes back is the result either way
type Value = string | number | File | null

export async function act(action: string, values: Record<string, Value | readonly Value[]>): Promise<ActionResult> {
  const body = new FormData()
  for (const [name, value] of Object.entries(values)) {
    for (const each of Array.isArray(value)
      ? value as readonly Value[]
      : [value as Value]) {
      if (each instanceof File)
        body.append(name, each)
      else
        body.append(name, String(each ?? ''))
    }
  }

  const response = await fetch(action, {
    method: 'POST',
    body,
    headers: { 'x-sveltekit-action': 'true' },
  })
  const result = deserialize(await response.text())

  if (result.type === 'success')
    await invalidateAll()
  else if (result.type === 'failure')
    await applyAction(result)
  return result
}
