import { error } from '@sveltejs/kit'

// The site-wide body limit is set for photo uploads. Every form a stranger can reach is a few short fields, and
// without a limit of their own each one would have the server hold a whole upload's worth in memory before it
// looked at a single field
export const SMALL_BODY_BYTES = 64 * 1024

function tooLarge() {
  try {
    error(413, 'Payload Too Large')
  }
  catch (thrown) {
    return thrown
  }
}

export function capBody(request: Request, limit = SMALL_BODY_BYTES) {
  if (Number(request.headers.get('content-length')) > limit)
    throw tooLarge()
  if (!request.body)
    return request

  // The length header is only the sender's word, and a chunked body has none. So the bytes are counted as they come
  let seen = 0
  const counted = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      seen += chunk.byteLength
      if (seen > limit)
        controller.error(tooLarge())
      else
        controller.enqueue(chunk)
    },
  }))

  return new Request(request.url, {
    method: request.method,
    headers: request.headers,
    body: counted,
    signal: request.signal,
    // Node wants this said out loud for a body that's a stream
    duplex: 'half',
  } as RequestInit)
}
