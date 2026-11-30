import { describe, expect, it } from 'vitest'
import { capBody } from './body.ts'

function post(body: BodyInit, headers: Record<string, string> = {}) {
  return new Request('http://where.example/login', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
    body,
    duplex: 'half',
  } as RequestInit)
}

// A body with no length header, handed over in pieces
function chunked(text: string, size: number) {
  const bytes = new TextEncoder().encode(text)
  let at = 0

  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (at >= bytes.length) {
        controller.close()
        return
      }
      controller.enqueue(bytes.subarray(at, at + size))
      at += size
    },
  })
}

describe('capBody', () => {
  it('lets a small form through untouched', async () => {
    const form = await capBody(post('email=sam%40example.com&message=hello'), 100).formData()

    expect(form.get('email')).toBe('sam@example.com')
    expect(form.get('message')).toBe('hello')
  })

  it('leaves a request without a body alone', () => {
    const request = new Request('http://where.example/logout', { method: 'POST' })
    expect(capBody(request, 100)).toBe(request)
  })

  it('turns away a body that says it is too large, before reading any of it', () => {
    expect(() => capBody(post('x', { 'content-length': '101' }), 100)).toThrow(expect.objectContaining({ status: 413 }))
  })

  it('stops reading a body that gave no length once it runs over', async () => {
    const request = capBody(post(chunked(`message=${'x'.repeat(500)}`, 50)), 100)
    await expect(request.formData()).rejects.toMatchObject({ status: 413 })
  })

  it('reads a body that gave no length and stays under', async () => {
    const form = await capBody(post(chunked('email=sam%40example.com', 5)), 100).formData()
    expect(form.get('email')).toBe('sam@example.com')
  })
})
