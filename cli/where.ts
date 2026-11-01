import type { DraftPlan, ImportPlan, RunOptions } from './lib.ts'
import { readFile } from 'node:fs/promises'
import process from 'node:process'
import { draftLine, writeDrafts } from './backfill/draft.ts'
import { flightyDrafts } from './backfill/flighty.ts'
import { importFiles } from './backfill/import.ts'
import { errorLine, HELP, plan, reason, run } from './lib.ts'

function config(): RunOptions | undefined {
  const baseUrl = process.env.WHERE_API_URL
  const key = process.env.WHERE_API_KEY
  if (!baseUrl || !key) {
    process.stderr.write('Set WHERE_API_URL and WHERE_API_KEY, in .env.cli or the environment.\n')
    process.exitCode = 2
    return
  }

  return { baseUrl, key, fetch }
}

async function draft({ file, out, homes, force }: DraftPlan) {
  let written
  try {
    const drafts = flightyDrafts(await readFile(file, 'utf8'), homes)
    written = await writeDrafts(drafts, out, force)
  }
  catch (error) {
    process.stderr.write(`${reason(error)}\n`)
    process.exitCode = 1
    return
  }

  for (const result of written)
    process.stdout.write(`${draftLine(result)}\n`)
}

async function backfill({ files, replaceStops }: ImportPlan) {
  const options = config()
  if (!options)
    return

  const failures = await importFiles(files, replaceStops, options, {
    ok: line => process.stdout.write(`${line}\n`),
    failed: line => process.stderr.write(`${line}\n`),
  })

  if (failures)
    process.exitCode = 1
}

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

  if (planned.kind === 'draft')
    return draft(planned)

  if (planned.kind === 'import')
    return backfill(planned)

  const options = config()
  if (!options)
    return

  let response
  try {
    response = await run(planned.request, options)
  }
  catch (error) {
    process.stderr.write(`${reason(error)}\n`)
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
