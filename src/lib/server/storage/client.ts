import type { Buffer } from 'node:buffer'
import { createReadStream } from 'node:fs'
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import { Readable } from 'node:stream'
import { DeleteObjectsCommand, GetObjectCommand, paginateListObjectsV2, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

export interface StoredFile {
  body: ReadableStream | Buffer
  contentType: string
}

export interface Storage {
  put: (key: string, body: Buffer, contentType: string) => Promise<void>
  delete: (keys: string[]) => Promise<void>
  url: (key: string) => Promise<string> | string
  get: (key: string) => Promise<StoredFile | null>
  /** What every file under a prefix weighs in bytes, by key */
  sizes: (prefix: string) => Promise<Map<string, number>>
}

export interface S3Config {
  bucket: string
  endpoint: string
  region: string
  accessKeyId?: string
  secretAccessKey?: string
}

// Local files are served by the app itself, so the URL is the photo route rather than the key
function photoPath(key: string) {
  const match = /^photos\/\d+\/(\d+)-(\w+)\.webp$/.exec(key)
  if (!match)
    throw new Error(`Not a photo key: ${key}`)
  return `/photos/${match[1]}/${match[2]}`
}

export function createLocalStorage(root: string): Storage {
  return {
    async put(key, body) {
      const path = join(root, key)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, body)
    },
    async delete(keys) {
      await Promise.all(keys.map(key => rm(join(root, key), { force: true })))
    },
    url: photoPath,
    async get(key) {
      const path = join(root, key)
      try {
        await stat(path)
      }
      catch {
        return null
      }
      return {
        body: Readable.toWeb(createReadStream(path)) as ReadableStream,
        contentType: 'image/webp',
      }
    },
    async sizes(prefix) {
      const dir = join(root, prefix)
      const entries = await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => [])
      const found = new Map<string, number>()

      for (const entry of entries) {
        if (!entry.isFile())
          continue

        const path = join(entry.parentPath, entry.name)
        found.set(relative(root, path).split(sep).join('/'), (await stat(path)).size)
      }

      return found
    },
  }
}

const S3_DELETE_BATCH = 1000

export function createS3Storage(config: S3Config): Storage {
  const client = new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    credentials: config.accessKeyId && config.secretAccessKey
      ? { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey }
      : undefined,
  })
  const Bucket = config.bucket

  return {
    async put(key, body, contentType) {
      await client.send(new PutObjectCommand({
        Bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }))
    },
    // DeleteObjects takes at most 1000 keys a call, and a whole space's photos run past that
    async delete(keys) {
      for (let start = 0; start < keys.length; start += S3_DELETE_BATCH) {
        await client.send(new DeleteObjectsCommand({
          Bucket,
          Delete: {
            Objects: keys.slice(start, start + S3_DELETE_BATCH).map(Key => ({ Key })),
          },
        }))
      }
    },
    url: key => getSignedUrl(client, new GetObjectCommand({ Bucket, Key: key }), { expiresIn: 300 }),
    async get(key) {
      try {
        const object = await client.send(new GetObjectCommand({ Bucket, Key: key }))
        if (!object.Body)
          return null
        return {
          body: object.Body.transformToWebStream() as ReadableStream,
          contentType: object.ContentType ?? 'application/octet-stream',
        }
      }
      catch (error) {
        if ((error as { name?: string }).name === 'NoSuchKey')
          return null
        throw error
      }
    },
    // A listing carries each object's size, a thousand to a call, so nothing is fetched to weigh it
    async sizes(prefix) {
      const found = new Map<string, number>()

      for await (const page of paginateListObjectsV2({ client }, { Bucket, Prefix: prefix })) {
        for (const object of page.Contents ?? []) {
          if (object.Key && object.Size !== undefined)
            found.set(object.Key, object.Size)
        }
      }

      return found
    },
  }
}
