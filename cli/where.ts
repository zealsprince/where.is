import process from 'node:process'
import { errorLine, HELP, plan, run } from './lib.ts'

async function main() {
  const planned = plan(process.argv.slice(2))
  if (planned.kind === 'help') {
    process.stdout.write(HELP)
    return
  }

  if (planned.kind === 'usage') {
    process.stderr.write(`${planned.message.trimEnd()}\n`)
    process.exitCode = 2
    return
  }

  const baseUrl = process.env.WHERE_API_URL
  const key = process.env.WHERE_API_KEY
  if (!baseUrl || !key) {
    process.stderr.write('Set WHERE_API_URL and WHERE_API_KEY, in .env.cli or the environment.\n')
    process.exitCode = 2
    return
  }

  let response
  try {
    response = await run(planned.request, { baseUrl, key, fetch })
  }
  catch (error) {
    // fetch only says "fetch failed", the reason is on the cause.
    const { message, cause } = error as Error
    const reason = cause instanceof Error
      ? `${message}: ${cause.message}`
      : message
    process.stderr.write(`${reason}\n`)
    process.exitCode = 1
    return
  }

  if (response.status >= 400) {
    process.stderr.write(`${errorLine(response)}\n`)
    process.exitCode = 1
    return
  }

  if (response.body === null)
    return

  const text = typeof response.body === 'string'
    ? response.body
    : JSON.stringify(response.body, null, 2)
  process.stdout.write(`${text}\n`)
}

main()
